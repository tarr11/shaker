//! Stateless, file-free requests for HTTP clients and the local MCP adapter.
use super::*;
use serde_json::Value;

fn json_reply(value: Value) -> Result<Reply, String> {
    Ok((JSON, serde_json::to_vec(&value).unwrap(), None))
}

pub fn catalog() -> Result<Reply, String> {
    let objects: Vec<_> = library()
        .into_iter()
        .map(|r| {
            json!({
                "preset":r.name,"material":r.material,"size_mm":r.size_mm,
                "wall_mm":r.wall_mm,"striker":r.striker,"shell":r.shell
            })
        })
        .collect();
    json_reply(json!({"objects":objects,"materials":materials::names(),
        "material_properties":materials::catalog(),
        "solvers":materials::solver::catalog(),
        "strikers":["mallet","knuckle","rod","peg","step","gait","latch","floor","drop","rattle","roll","rub","scrape","pair"],
        "rooms":words::spaces().iter().map(|p|p.0).chain(["dry"]).collect::<Vec<_>>(),
        "water":water::presets(),"controls":soundlab_physics::studio::CONTROLS}))
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Example {
    id: String,
    group: String,
    title: String,
    preset: String,
    partner: Option<String>,
    room: Option<String>,
    stereo: Option<soundlab_physics::room::Stereo>,
    #[serde(default)]
    set: serde_json::Map<String, Value>,
}

fn collection() -> Result<Vec<Example>, String> {
    decode(include_bytes!("examples.json"))
}

pub fn examples() -> Result<Reply, String> {
    let rows = collection()?
        .into_iter()
        .map(|item| {
            json!({
                "id":item.id,"group":item.group,"title":item.title,"preset":item.preset
            })
        })
        .collect::<Vec<_>>();
    json_reply(json!({"examples":rows}))
}

fn example(id: &str) -> Result<Value, String> {
    let item = collection()?
        .into_iter()
        .find(|item| item.id == id)
        .ok_or_else(|| format!("Unknown example '{id}'. Use an id from /v1/examples"))?;
    let mut spec = RequestSpec {
        preset: Some(item.preset),
        room: item.room,
        set: item.set,
        ..Default::default()
    };
    if let Some(name) = item.partner {
        spec.set.insert(
            "partner".into(),
            resolve(RequestSpec {
                preset: Some(name),
                ..Default::default()
            })?,
        );
    }
    let mut value = resolve(spec)?;
    if let Some(pair) = item.stereo {
        value["room"]["stereo"] = json!(pair);
    }
    Ok(value)
}

#[derive(Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RequestSpec {
    example: Option<String>,
    preset: Option<String>,
    recipe: Option<Value>,
    description: Option<String>,
    room: Option<String>,
    dimensions_mm: Option<[Option<f64>; 3]>,
    #[serde(default)]
    set: serde_json::Map<String, Value>,
}

pub(super) fn resolve(mut spec: RequestSpec) -> Result<Value, String> {
    if let Some(id) = spec.example.take() {
        if spec.preset.is_some() || spec.recipe.is_some() {
            return Err("Choose just one example, preset or recipe".into());
        }
        spec.recipe = Some(example(&id)?)
    }
    let mut value = match (spec.preset, spec.recipe) {
        (Some(name), None) => library()
            .into_iter()
            .find(|r| r.name.eq_ignore_ascii_case(&name))
            .map(|r| json!(r))
            .or_else(|| {
                water::presets()
                    .into_iter()
                    .find(|w| json!(w.kind) == name.to_ascii_lowercase())
                    .map(|w| json!(w))
            })
            .ok_or_else(|| format!("Unknown preset '{name}'. See /v1/catalog"))?,
        (None, Some(v)) if v.is_object() => v,
        (None, None) if spec.description.is_some() => json!(library().remove(0)),
        _ => return Err("Supply one preset or recipe, or start with an object description".into()),
    };
    if let Some(text) = spec.description {
        let r: Recipe = serde_json::from_value(value)
            .map_err(|e| format!("Description requires a prop: {e}"))?;
        value = json!(words::describe(&r, &text)?);
    }
    let liquid = value.get("kind").is_some();
    if let Some(name) = spec.room {
        if spec.set.contains_key("room") {
            return Err("Specify a room only once".into());
        }
        value["room"] = if name.eq_ignore_ascii_case("dry") {
            Value::Null
        } else {
            json!(
                words::spaces()
                    .into_iter()
                    .find(|p| p.0.eq_ignore_ascii_case(&name))
                    .ok_or("Unknown room")?
                    .1
            )
        };
    }
    if spec.set.contains_key("material") {
        value["properties"] = Value::Null;
    }
    if spec.set.get("striker").is_some_and(|v| v != "pair") {
        value["partner"] = Value::Null;
    }
    if spec.dimensions_mm.is_some() && spec.set.contains_key("size_mm") {
        return Err("Specify dimensions_mm or size_mm separately".into());
    }
    for (key, v) in spec.set {
        if matches!(key.as_str(), "version" | "obj" | "kind") {
            return Err(format!("Cannot override {key}"));
        }
        value[key] = v;
    }
    if liquid {
        if spec.dimensions_mm.is_some() {
            return Err("Dimensions require a prop".into());
        }
        let w: Water = serde_json::from_value(value).map_err(|e| e.to_string())?;
        w.validate()?;
        return Ok(json!(w));
    }
    let mut r: Recipe = serde_json::from_value(value).map_err(|e| e.to_string())?;
    if spec.dimensions_mm.is_some() {
        r = r.reshape(spec.dimensions_mm)?;
    }
    r.mesh()?;
    if let Some(p) = &r.partner {
        p.mesh()?;
    }
    Ok(json!(r))
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Comparison {
    design: RequestSpec,
    peaks: Vec<soundlab_physics::measure::Peak>,
    anchor: Option<usize>,
}

#[derive(serde::Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
enum Fit {
    Wall {
        design: RequestSpec,
        mass_kg: f64,
    },
    Material {
        design: RequestSpec,
        first_hz: f64,
        mass_kg: Option<f64>,
        t60_seconds: Option<f64>,
    },
}
fn prop(spec: RequestSpec) -> Result<Recipe, String> {
    let r = resolve(spec)?;
    if r.get("kind").is_some() {
        return Err("Supply a prop design for this operation".into());
    }
    serde_json::from_value(r).map_err(|e| e.to_string())
}
fn calibrate(studio: &mut Studio, fit: Fit) -> Result<Reply, String> {
    let (r, report) = match fit {
        Fit::Wall { design, mass_kg } => {
            let mut r = prop(design)?;
            let fit = r.fit_wall(mass_kg)?;
            r.wall_mm = fit["wall_mm"].as_f64().ok_or("Missing fitted wall")?;
            (r, fit)
        }
        Fit::Material {
            design,
            first_hz,
            mass_kg,
            t60_seconds,
        } => {
            let mut r = prop(design)?;
            let fit = studio.fit(
                &r,
                &soundlab_physics::studio::Measurement {
                    first_hz,
                    mass_kg,
                    t60_seconds,
                },
            )?;
            r.properties = Some(fit.clone());
            (r, json!(fit))
        }
    };
    r.validate()?;
    json_reply(json!({"recipe":r,"fit":report}))
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Obj {
    name: String,
    obj: String,
}

fn imported(rows: Vec<usd::Entry>) -> Result<Reply, String> {
    let entries = rows
        .into_iter()
        .map(|entry| match entry.outcome {
            Ok(recipe) => json!({"path":entry.path,"recipe":recipe}),
            Err(error) => json!({"path":entry.path,"error":error}),
        })
        .collect::<Vec<_>>();
    json_reply(json!({"entries":entries}))
}

fn decode<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T, String> {
    serde_json::from_slice(bytes).map_err(|e| format!("Invalid request: {e}"))
}

pub fn post(path: &str, bytes: &[u8], studio: &mut Studio) -> Result<Reply, String> {
    match path {
        "/v1/measure" => {
            return json_reply(
                json!({"peaks":soundlab_physics::measure::wav(bytes).map_err(|e|format!("{e:#}"))?}),
            );
        }
        "/v1/compare-peaks" => {
            let c: Comparison = decode(bytes)?;
            return json_reply(studio.compare_peaks(&prop(c.design)?, &c.peaks, c.anchor)?);
        }
        "/v1/game" => return game::package(bytes,studio),
        "/v1/scene" => return scene(studio, decode(bytes)?),
        "/v1/resize" => return resize(studio, decode(bytes)?),
        "/v1/fit" => return calibrate(studio, decode(bytes)?),
        "/v1/import/usd" => {
            return imported(usd::scene(bytes.to_vec()).map_err(|e| format!("{e:#}"))?);
        }
        "/v1/import/gltf" => return imported(gltf::scene(bytes).map_err(|e| format!("{e:#}"))?),
        "/v1/import/obj" => {
            let Obj { name, obj } = decode(bytes)?;
            let recipe = usd::labelled(&name, obj);
            recipe.mesh()?;
            return json_reply(json!({"entries":[{"path":name,"recipe":recipe}]}));
        }
        _ => {}
    }
    if path == "/v1/variations" {
        return variations::make(bytes, studio);
    }
    let v = resolve(decode(bytes)?)?;
    if path == "/v1/recipe" {
        return json_reply(v);
    }
    if path != "/v1/render" {
        if v.get("kind").is_some() {
            let w: Water = serde_json::from_value(v).map_err(|e| e.to_string())?;
            return match path {
                "/v1/bank" | "/v1/unreal" => {
                    Ok(("application/zip", w.bank(path == "/v1/unreal")?, None))
                }
                "/v1/ir" => Ok((
                    "audio/wav",
                    w.room.ok_or("Select a room first")?.response_wav()?,
                    None,
                )),
                _ => Err("Unsupported water operation".into()),
            };
        }
        let r: Recipe = serde_json::from_value(v).map_err(|e| e.to_string())?;
        return match path {
            "/v1/inspect" => json_reply(studio.resonances(&r)?),
            "/v1/bank" => Ok(("application/zip", studio.pack(&r)?, None)),
            "/v1/unreal" => Ok(("application/zip", studio.unreal(&r)?, None)),
            "/v1/ir" => Ok(("audio/wav", impulse(&r)?, None)),
            "/v1/usd" => Ok((
                "text/plain",
                usd::write(&r).map_err(|e| format!("{e:#}"))?.into_bytes(),
                None,
            )),
            _ => Err("Unknown operation".into()),
        };
    }
    let (audio, meta) = render_value(studio, v)?;
    // Header values must be ASCII even for user-supplied names.
    let info = meta
        .to_string()
        .encode_utf16()
        .map(|u| {
            if u < 128 {
                (u as u8 as char).to_string()
            } else {
                format!("\\u{u:04x}")
            }
        })
        .collect();
    Ok(("audio/wav", audio, Some(info)))
}

pub(super) fn render_value(studio: &mut Studio, v: Value) -> Result<(Vec<u8>, Value), String> {
    let (audio, mut meta) = if v.get("kind").is_some() {
        let w: Water = serde_json::from_value(v).map_err(|e| e.to_string())?;
        w.render()?
    } else {
        let r: Recipe = serde_json::from_value(v).map_err(|e| e.to_string())?;
        studio.render(&r)?
    };
    meta.as_object_mut().unwrap().remove("events");
    Ok((audio, meta))
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Resize {
    design: RequestSpec,
    first_hz: Option<f64>,
    mass_kg: Option<f64>,
}

/// Similar bodies at fixed material have f proportional to 1/L and mass
/// proportional to L^3. Always solve the new mesh and report the residual.
/// Discretization or a change in the set of audible modes can break similarity.
fn resize(studio: &mut Studio, goal: Resize) -> Result<Reply, String> {
    let mut r = prop(goal.design)?;
    let (metric, target) = match (goal.first_hz, goal.mass_kg) {
        (Some(f), None) if (20.0..=20000.).contains(&f) => ("first_hz", f),
        (None, Some(m)) if m > 0. => ("mass_kg", m),
        _ => return Err("Choose one target, first_hz (20–20000) or positive mass_kg".into()),
    };
    let observe = |s: &mut Studio, r: &Recipe| -> Result<Value, String> {
        let report = s.resonances(r)?;
        Ok(
            json!({"size_mm":r.size_mm,"wall_mm":r.wall_mm,"mass_kg":report["mass_kg"],
        "first_hz":report["modes"][0]["hz"],"warnings":report["warnings"],"limited":report["limited"]}),
        )
    };
    let before = observe(studio, &r)?;
    let current = before[metric]
        .as_f64()
        .filter(|v| *v > 0.)
        .ok_or("No usable starting mode or mass")?;
    let scale = if metric == "first_hz" {
        current / target
    } else {
        (target / current).cbrt()
    };
    r.size_mm *= scale;
    if !(20.0..=2000.).contains(&r.size_mm) {
        return Err(format!(
            "Target requires {:.3} mm. Use a target giving a longest side of 20–2000 mm",
            r.size_mm
        ));
    }
    r.wall_mm *= scale;
    if let Some(skin) = &mut r.facing {
        skin.thickness_mm *= scale
    }
    r.validate()?;
    let after = observe(studio, &r)?;
    let achieved = after[metric]
        .as_f64()
        .ok_or("Resized object has no audible first mode. Try a closer target")?;
    let error_percent = 100. * (achieved / target - 1.);
    json_reply(
        json!({"recipe":r,"metric":metric,"target":target,"scale":scale,
    "before":before,"after":after,"error_percent":error_percent,"within_one_percent":error_percent.abs()<=1.}),
    )
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum BankFormat {
    Wav,
    Unreal,
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Scene {
    format: BankFormat,
    entries: Vec<SceneItem>,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct SceneItem {
    path: String,
    design: RequestSpec,
}

fn scene(studio: &mut Studio, scene: Scene) -> Result<Reply, String> {
    if !(1..=32).contains(&scene.entries.len()) {
        return Err("Supply 1–32 prop designs for the scene".into());
    }
    let mut names = std::collections::HashSet::new();
    let mut rows = Vec::new();
    for item in scene.entries {
        let path = item.path.trim().to_owned();
        if path.is_empty()
            || path.len() > 512
            || path.chars().any(char::is_control)
            || !names.insert(path.clone())
        {
            return Err("Each scene entry needs a unique non-empty path of up to 512 bytes".into());
        }
        rows.push(usd::Entry {
            path,
            outcome: prop(item.design),
        });
    }
    let data = studio.scene_bank(&rows, matches!(scene.format, BankFormat::Unreal))?;
    Ok(("application/zip", data, None))
}

/// Ship a fixed, source-only adapter. Nothing in the workspace, generated
/// sound folders or local agent configuration is read at request time.
pub fn adapter() -> Result<Reply, String> {
    use std::io::{Cursor, Write};
    use zip::{ZipWriter, write::SimpleFileOptions};
    macro_rules! source {
        ($path:literal) => {
            (
                $path,
                include_bytes!(concat!("../../../../", $path)).as_slice(),
            )
        };
    }
    let files=[
        ("package.json",br#"{"name":"soundlab-remote","private":true,"scripts":{"setup:mcp":"node clients/mcp/setup.mjs"}}"#.as_slice()),
        ("README.md",include_bytes!("../../../../clients/mcp/remote.md").as_slice()),
        source!("clients/mcp/setup.mjs"),
        source!("clients/mcp/server.mjs"),
        source!("clients/mcp/endpoint.mjs"),
        source!("clients/mcp/discover.mjs"),
        source!("clients/mcp/test.mjs"),
        source!("clients/mcp/package.json"),
        source!("clients/mcp/package-lock.json"),
        source!("skills/soundlab/SKILL.md"),
        source!("skills/soundlab/agents/openai.yaml"),
    ];
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (path, content) in files {
        zip.start_file(
            format!("soundlab-mcp/{path}"),
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored),
        )
        .map_err(|e| e.to_string())?;
        zip.write_all(content).map_err(|e| e.to_string())?;
    }
    Ok((
        "application/zip",
        zip.finish().map_err(|e| e.to_string())?.into_inner(),
        None,
    ))
}
