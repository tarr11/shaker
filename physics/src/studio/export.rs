use super::*;
use std::io::{Cursor, Write};
use zip::{ZipWriter, write::SimpleFileOptions};

impl Studio {
    /// Bake once, then vary the contact independently. Keep one common gain across the bank.
    pub fn pack(&mut self, r: &Recipe) -> Result<Vec<u8>, String> {
        self.bank(r, false)
    }
    pub fn unreal(&mut self, r: &Recipe) -> Result<Vec<u8>, String> {
        self.bank(r, true)
    }
    fn bank(&mut self, r: &Recipe, unreal: bool) -> Result<Vec<u8>, String> {
        r.validate()?;
        let mut clips = Vec::new();

        let contacts: &[&str] = match r.striker.as_str() {
            "pair" => &["pair"],
            "rattle" => &["rattle"],
            "roll" => &["roll"],
            "drop" => &["drop"],
            "peg" => &["peg"],
            "gait" => &["gait"],
            "step" => &["step"],
            "latch" => &["latch"],
            "rub" | "scrape" => &["rub", "scrape"],
            _ => &STRIKERS,
        };
        // Keep three distinct speeds even at the limits of the supported range.
        let mid = r.speed.clamp(0.1, 4. / 1.5);
        for &contact in contacts {
            for (strength, speed) in [("light", mid * 0.5), ("medium", mid), ("heavy", mid * 1.5)] {
                let mut event = r.clone();
                event.striker = contact.into();
                event.speed = speed;
                event.receiver = None;
                let Event { audio, info, stems } = self.event(&event)?;
                let mut add_clip = |source: &str, audio: Vec<f64>| {
                    let mut meta = info.clone();
                    let file = format!("{contact}_{strength}{source}.wav");
                    let level = audio.iter().map(|s| s.abs()).fold(0., f64::max);

                    meta["peak_pa"] = json!(level);
                    meta["peak_db"] = json!(20. * (level / 2e-5).log10());
                    meta["file"] = json!(file);
                    meta["speed_m_s"] = json!(speed);
                    meta["contact"] = json!(contact);
                    meta["strength"] = json!(strength);
                    clips.push((file, audio, meta));
                };
                add_clip("", audio);
                if let Some([a, b]) = stems {
                    add_clip("_a", a);
                    add_clip("_b", b);
                }
            }
        }
        write_bank(
            r,
            clips,
            unreal,
            "1 m from centre of mass along (0.36, 0.48, 0.8)",
        )
    }
}

impl crate::water::Water {
    pub fn bank(&self, unreal: bool) -> Result<Vec<u8>, String> {
        let mut dry = self.clone();
        dry.room = None;
        let mut clips = vec![];
        for i in 0..4 {
            dry.seed = self.seed.wrapping_add(i);
            let (signal, mut meta) = dry.pressure()?;
            meta.as_object_mut().unwrap().remove("events");
            let file = format!("{}_{i:02}.wav", json!(dry.kind).as_str().unwrap());
            meta["file"] = json!(file);
            meta["seed"] = json!(dry.seed);
            meta["contact"] = json!(dry.kind);
            meta["speed_m_s"] = json!((2. * 9.81 * dry.height_m).sqrt());
            clips.push((file, signal, meta));
        }
        write_bank(
            self,
            clips,
            unreal,
            "Estimated pressure 1 m from water surface",
        )
    }
}

fn write_bank(
    r: &impl Serialize,
    mut clips: Vec<(String, Vec<f64>, Value)>,
    unreal: bool,
    receiver: &str,
) -> Result<Vec<u8>, String> {
    let mut peak = clips
        .iter()
        .flat_map(|c| c.1.iter())
        .map(|p| p.abs())
        .fold(0., f64::max);
    if !peak.is_finite() || peak <= 0. {
        return Err("Cannot export a silent bank".into());
    }
    if !unreal {
        peak = peak.max(render::FULL_SCALE_PA)
    }
    if unreal {
        // Leave 1 dB for dither and roundoff. Restore relative bank levels
        // by applying the same reference gain at playback.
        peak *= 10f64.powf(1. / 20.);
    }
    let gain = render::FULL_SCALE_PA / peak;
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let mut add = |path: &str, data: &[u8]| -> Result<(), String> {
        zip.start_file(
            path,
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored),
        )
        .map_err(|e| e.to_string())?;
        zip.write_all(data).map_err(|e| e.to_string())
    };
    if unreal {
        add(
            "import_bank.py",
            include_bytes!("../../../clients/unreal/import_bank.py"),
        )?;
        add(
            "README.txt",
            include_bytes!("../../../clients/unreal/README.txt"),
        )?;
    }
    let mut seed = 7u64;
    let mut uniform = || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 11) as f64 / 9007199254740992.
    };
    for (file, signal, info) in &mut clips {
        info["clipped"] = json!(false);
        if unreal {
            for p in signal.iter_mut() {
                *p = *p / peak + (uniform() - uniform()) / 32767.;
            }
            add(file, &render::wav(signal, 1.))?;
            continue;
        }
        for p in signal.iter_mut() {
            *p *= gain
        }
        add(file, &render::wav24_calibrated(signal))?;
    }
    let manifest = json!({"version":1,"dry":true,"sample_rate":48000,"bits":if unreal{16}else{24},"full_scale_pa":peak,
            "receiver":receiver,"clips":clips.into_iter().map(|x|x.2).collect::<Vec<_>>()});
    add(
        "manifest.json",
        &serde_json::to_vec_pretty(&manifest).unwrap(),
    )?;
    add("recipe.json", &serde_json::to_vec_pretty(r).unwrap())?;
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

impl Studio {
    /// Flatten a group of individually calibrated banks into one editor bundle.
    /// The generated directory names are independent of user-supplied USD paths.
    pub fn unreal_scene(&mut self, entries: &[usd::Entry]) -> Result<Vec<u8>, String> {
        self.scene_bank(entries, true)
    }

    pub fn scene_bank(&mut self, entries: &[usd::Entry], unreal: bool) -> Result<Vec<u8>, String> {
        use zip::ZipArchive;
        if entries.is_empty() {
            return Err("No props selected".into());
        }
        let mut out = ZipWriter::new(Cursor::new(Vec::new()));
        let options =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        let mut report = vec![];
        let mut succeeded = 0;
        let mut total = 0u64;
        for (i, entry) in entries.iter().enumerate() {
            let path = &entry.path;
            let folder = format!("prop_{i:04}");
            let bank = entry
                .outcome
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|r| self.bank(r, unreal));
            let bytes = match bank {
                Ok(b) => b,
                Err(e) => {
                    report.push(json!({"path":path,"error":e}));
                    continue;
                }
            };
            total += bytes.len() as u64;
            if total > 512 * 1024 * 1024 {
                return Err("Scene exceeds 512 MiB. Export smaller groups of props.".into());
            }
            let mut input = ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
            for j in 0..input.len() {
                let mut f = input.by_index(j).map_err(|e| e.to_string())?;
                if matches!(f.name(), "README.txt" | "import_bank.py") {
                    continue;
                }
                out.start_file(format!("{folder}/{}", f.name()), options)
                    .map_err(|e| e.to_string())?;
                std::io::copy(&mut f, &mut out).map_err(|e| e.to_string())?;
            }
            succeeded += 1;
            report.push(json!({"path":path,"folder":folder}));
        }
        if succeeded == 0 {
            return Err(format!("No banks rendered. {}", report[0]["error"]));
        }
        out.start_file("scene.json", options)
            .map_err(|e| e.to_string())?;
        serde_json::to_writer_pretty(&mut out, &report).map_err(|e| e.to_string())?;
        if unreal {
            for (name, contents) in [
                (
                    "import_bank.py",
                    include_str!("../../../clients/unreal/import_bank.py"),
                ),
                (
                    "README.txt",
                    include_str!("../../../clients/unreal/README.txt"),
                ),
            ] {
                out.start_file(name, options).map_err(|e| e.to_string())?;
                out.write_all(contents.as_bytes())
                    .map_err(|e| e.to_string())?;
            }
        }
        Ok(out.finish().map_err(|e| e.to_string())?.into_inner())
    }
}

impl Studio {
    /// Bake only the action the game actually uses. Keep one reference
    /// across all speed tiers of this action and omit paired-body stems.
    pub fn game_impact(
        &mut self,
        prop: Recipe,
        speeds: &[f64],
        unreal: bool,
    ) -> Result<Vec<u8>, String> {
        self.game_prop(prop, speeds, false, unreal)
    }
    pub fn game_gait(&mut self, prop: Recipe, count: u32, unreal: bool) -> Result<Vec<u8>, String> {
        if prop.striker != "gait" || !(1..=6).contains(&count) {
            return Err("Expected 1–6 gait takes".into());
        }
        prop.validate()?;
        let speeds = vec![prop.speed; count as usize];
        self.game_prop(prop, &speeds, true, unreal)
    }
    fn game_prop(
        &mut self,
        mut prop: Recipe,
        speeds: &[f64],
        cycle: bool,
        unreal: bool,
    ) -> Result<Vec<u8>, String> {
        prop.room = None;
        prop.receiver = None;
        let mut clips = Vec::new();
        for (i, &speed) in speeds.iter().enumerate() {
            let mut take = prop.clone();
            take.speed = speed;
            if cycle {
                let seed = (take.setting("seed") as u32).wrapping_add(i as u32);
                take.contacts
                    .entry("gait".into())
                    .or_default()
                    .insert("seed".into(), seed as f64);
            }
            let Event {
                audio, mut info, ..
            } = self.event(&take)?;
            let file = format!("take_{i:02}.wav");
            info["file"] = json!(file);
            if cycle {
                info["seed"] = json!(take.setting("seed") as u32);
            }
            info["contact"] = json!(take.striker);
            info["speed_m_s"] = json!(speed);
            for k in ["cached", "solve_seconds"] {
                info.as_object_mut().unwrap().remove(k);
            }
            clips.push((file, audio, info));
        }
        write_bank(&prop, clips, unreal, "Standard dry game receiver at 1 m")
    }

    pub fn game_water(
        &mut self,
        mut water: crate::water::Water,
        count: u32,
        unreal: bool,
    ) -> Result<Vec<u8>, String> {
        water.room = None;
        let mut clips = Vec::new();
        for i in 0..count {
            let mut take = water.clone();
            take.seed = take.seed.wrapping_add(i);
            let (audio, mut info) = take.pressure()?;
            info.as_object_mut().unwrap().remove("events");
            let file = format!("take_{i:02}.wav");
            info["file"] = json!(file);
            info["contact"] = json!(take.kind);
            info["speed_m_s"] = json!((2. * 9.81 * take.height_m).sqrt());
            info["seed"] = json!(take.seed);
            clips.push((file, audio, info));
        }
        write_bank(
            &water,
            clips,
            unreal,
            "Estimated pressure 1 m from water surface",
        )
    }
}
