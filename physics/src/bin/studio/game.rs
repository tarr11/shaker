//! Stable event names are the contract between an agent and game code.
//! Never ship a partial binding table or silently change playback semantics.
use super::{
    api::{RequestSpec, resolve},
    *,
};
use serde::Deserialize;
use serde_json::Value;
use std::io::{Cursor, Write};
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Format {
    Wav,
    Unreal,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Project {
    format: Format,
    events: Vec<Cue>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Cue {
    event: String,
    design: RequestSpec,
    speeds_m_s: Option<Vec<f64>>,
    takes: Option<u32>,
    mix_group: Option<String>,
}

fn bake(s: &mut Studio, c: Cue, unreal: bool) -> Result<Vec<u8>, String> {
    let design = resolve(c.design)?;
    if design.get("kind").is_some() {
        let water: Water = serde_json::from_value(design).map_err(|e| e.to_string())?;
        let count = c.takes.unwrap_or(1);
        if c.speeds_m_s.is_some() || !(1..=6).contains(&count) {
            return Err("For water, use 1–6 takes and omit speeds_m_s".into());
        }
        return s.game_water(water, count, unreal);
    }
    let prop: Recipe = serde_json::from_value(design).map_err(|e| e.to_string())?;
    if prop.striker == "gait"
        && let Some(takes) = c.takes
    {
        if c.speeds_m_s.is_some() || !(1..=6).contains(&takes) {
            return Err("Choose 1–6 gait takes or speed tiers, not both".into());
        }
        return s.game_gait(prop, takes, unreal);
    }
    let speeds = c.speeds_m_s.unwrap_or_else(|| vec![prop.speed]);
    if c.takes.is_some()
        || !(1..=6).contains(&speeds.len())
        || speeds.windows(2).any(|a| a[0] >= a[1])
        || speeds.iter().any(|x| !(0.05..=4.).contains(x))
    {
        return Err(
            "For props, omit takes and use 1–6 increasing speeds_m_s between 0.05 and 4".into(),
        );
    }
    s.game_impact(prop, &speeds, unreal)
}

pub fn package(bytes: &[u8], studio: &mut Studio) -> Result<Reply, String> {
    let project: Project = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if !(1..=32).contains(&project.events.len()) {
        return Err("Supply 1–32 game events".into());
    }
    let mut seen = std::collections::HashSet::new();
    let mut folders = Vec::new();
    for cue in &project.events {
        let key = &cue.event;
        if let Some(group) = &cue.mix_group {
            if group.is_empty()
                || group.len() > 64
                || !group
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
            {
                return Err(
                    "Use 1–64 letters, digits, dots, underscores or hyphens for mix_group".into(),
                );
            }
        }
        let folder = format!("sfx_{}", key.to_ascii_lowercase().replace(['.', '-'], "_"));
        if key.len() > 64
            || !key.starts_with(|ch: char| ch.is_ascii_alphabetic())
            || !key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
            || !seen.insert(folder.clone())
        {
            return Err(format!(
                "Invalid or overlapping event '{key}'. Use a letter followed by letters, digits, dots, underscores or hyphens. Folder names must stay unique after normalization."
            ));
        }
        folders.push(folder);
    }
    let unreal = matches!(project.format, Format::Unreal);
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let mut index = serde_json::Map::new();
    // Explicit groups share a pressure reference across events. An unnamed
    // cue always has its own group, even if its ID matches a group name.
    let mut levels = std::collections::HashMap::<(bool, String), f64>::new();
    let mut memberships = Vec::new();
    let mut total = 0usize;
    let mut add = |path: &str, data: &[u8]| -> Result<(), String> {
        total += data.len();
        if total > 256 * 1024 * 1024 {
            return Err("Split the game audio into packages below 256 MiB".into());
        }
        zip.start_file(
            path,
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored),
        )
        .map_err(|e| e.to_string())?;
        zip.write_all(data).map_err(|e| e.to_string())
    };
    for (cue, folder) in project.events.into_iter().zip(folders) {
        let event = cue.event.clone();
        let group = (
            cue.mix_group.is_some(),
            cue.mix_group.clone().unwrap_or_else(|| event.clone()),
        );
        let data = bake(studio, cue, unreal).map_err(|e| format!("Event {event}: {e}"))?;
        let mut bank = ZipArchive::new(Cursor::new(data)).map_err(|e| e.to_string())?;
        let manifest: Value =
            serde_json::from_reader(bank.by_name("manifest.json").map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        let clips = manifest["clips"].as_array().ok_or("Missing sound clips")?;
        let mut variants = Vec::new();
        for clip in clips {
            let filename = clip["file"].as_str().ok_or("Missing clip path")?;
            let path = format!("{folder}/{filename}");
            let mut samples = Vec::new();
            bank.by_name(filename)
                .map_err(|e| e.to_string())?
                .read_to_end(&mut samples)
                .map_err(|e| e.to_string())?;
            add(&path, &samples)?;
            variants.push(json!({"file":path,"speed_m_s":clip["speed_m_s"],"seconds":clip["seconds"],"seed":clip["seed"]}));
        }
        let strategy = if variants.len() == 1 {
            "single"
        } else if clips[0].get("seed").is_some() {
            "cycle"
        } else {
            "nearest_speed"
        };
        let peak = clips
            .iter()
            .filter_map(|c| c["peak_pa"].as_f64())
            .fold(0., f64::max);
        if peak <= 0. {
            return Err(format!("No measured peak for {event}"));
        }
        let looping = clips[0]["loop"].as_bool().unwrap_or(false);
        // Reserve more room for continuous sources. Keep all speed tiers
        // and alternates at the same gain, with no edits to the WAV samples.
        let target = if looping { 0.1 } else { 0.25 };
        let factor = levels.entry(group.clone()).or_insert(f64::INFINITY);
        *factor = factor.min(target / peak);
        let full_scale = manifest["full_scale_pa"].as_f64().unwrap();
        memberships.push((event.clone(), group, full_scale));
        index.insert(event,json!({
            "folder":folder,"select":strategy,"loop":looping,"gain":full_scale/20.,
            "peak_pa":peak,"clips":variants,"warnings":clips[0].get("warnings").cloned().unwrap_or(json!([]))
        }));
        for name in ["manifest.json", "recipe.json"] {
            let mut buf = Vec::new();
            bank.by_name(name)
                .map_err(|e| e.to_string())?
                .read_to_end(&mut buf)
                .map_err(|e| e.to_string())?;
            add(&format!("{folder}/{name}"), &buf)?;
        }
    }
    for (event, group, full_scale) in memberships {
        index.get_mut(&event).unwrap()["mix_gain"] = json!(full_scale * levels[&group]);
    }
    add(
        "events.json",
        &serde_json::to_vec_pretty(&json!({"version":1,"events":index})).unwrap(),
    )?;
    add("soundlab.json", bytes)?;
    if unreal {
        add(
            "import_bank.py",
            include_bytes!("../../../../clients/unreal/import_bank.py"),
        )?;
    } else {
        add(
            "soundlab-player.mjs",
            include_bytes!("../../../../clients/game/soundlab-player.mjs"),
        )?;
    }
    Ok((
        "application/zip",
        zip.finish().map_err(|e| e.to_string())?.into_inner(),
        None,
    ))
}
