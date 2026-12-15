//! Local-only Soundlab authoring and batch export.
#[path="studio/api.rs"]
mod api;
#[path="studio/variations.rs"]
mod variations;
#[path="studio/game.rs"]
mod game;
use serde_json::json;
use soundlab_physics::water::{self,Water};
use soundlab_physics::studio::{materials, Recipe, STRIKERS, Studio, library};
use soundlab_physics::studio::{gltf,usd, words};
use std::path::Path;
use std::{fs, io::Read};
use tiny_http::{Header, Method, Request, Response, Server};

fn impulse(r: &Recipe) -> Result<Vec<u8>, String> {
    let room = r.room.as_ref().ok_or("Select a room first")?;
    room.response_wav()
}

#[derive(serde::Deserialize, serde::Serialize)]
enum ProjectFormat {
    #[serde(rename = "soundlab-scene-1")]
    SceneV1,
}

#[derive(serde::Deserialize, serde::Serialize)]
struct Project {
    #[serde(rename = "type")]
    format: ProjectFormat,
    // Index in the mesh selector, which omits failed rows.
    selected: usize,
    rows: Vec<usd::Entry>,
}

fn project(bytes: &[u8]) -> Result<Project, String> {
    let group: Project = serde_json::from_slice(bytes).map_err(|e| format!("Invalid scene: {e}"))?;
    let mut count = 0;
    for row in &group.rows {
        if let Ok(recipe) = &row.outcome {
            recipe.mesh().map_err(|e| format!("{}: {e}", row.path))?;
            if let Some(partner) = &recipe.partner {
                partner.mesh().map_err(|e| format!("{}: {e}", row.path))?;
            }
            count += 1;
        }
    }
    if group.selected >= count {
        return Err("Scene has no such selected mesh".into());
    }
    Ok(group)
}

fn read_scene(file: &str) -> Result<Vec<usd::Entry>, String> {
    let bytes = fs::read(file).map_err(|e| e.to_string())?;
    match Path::new(file).extension().and_then(|v|v.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "glb" | "gltf" => gltf::scene(&bytes),
        "json" => return Ok(project(&bytes)?.rows),
        _ => usd::scene(bytes),
    }.map_err(|e|format!("{file}: {e:#}"))
}

fn inputs(input: &str) -> Result<Vec<Recipe>, String> {
    if let Some(r) = library()
        .into_iter()
        .find(|r| r.name.eq_ignore_ascii_case(input))
    {
        return Ok(vec![r]);
    }
    let path = Path::new(input);
    let bytes = fs::read(path).map_err(|e| format!("{input}: {e}"))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_lowercase();
    match ext.as_str() {
        "usd" | "usdc" | "usda" => usd::read(bytes).map_err(|e| format!("{input}: {e:#}")),
        "glb"|"gltf"=>gltf::scene(&bytes).map_err(|e|format!("{input}: {e:#}"))?.into_iter().map(|r|r.outcome).collect(),
        "obj" => Ok(vec![usd::labelled(
            path.file_stem().unwrap().to_str().unwrap_or("Object"),
            String::from_utf8(bytes).map_err(|e| e.to_string())?,
        )]),
        _ => serde_json::from_slice(&bytes)
            .map(|v| vec![v])
            .map_err(|e| format!("{input}: {e}")),
    }
}

fn batch(studio: &mut Studio, source: &str, dir: &str) -> Result<(), String> {
    let rows = match Path::new(source)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "usd" | "usda" | "usdc" | "glb" | "gltf" => read_scene(source)?,
        "json" if serde_json::from_slice::<serde_json::Value>(
            &fs::read(source).map_err(|e| e.to_string())?
        ).is_ok_and(|v| v["type"] == "soundlab-scene-1") => read_scene(source)?,
        _ => inputs(source)?
            .into_iter()
            .map(|r| usd::Entry {
                path: r.name.clone(),
                outcome: Ok(r),
            })
            .collect(),
    };
    let dir = Path::new(dir);
    fs::create_dir(dir).map_err(|e| format!("Choose a new output directory: {e}"))?;
    let mut manifest = Vec::new();
    let mut failed = 0;
    for (i, row) in rows.iter().enumerate() {
        let path = &row.path;
        let r = match &row.outcome {
            Ok(r) => r,
            Err(e) => {
                failed += 1;
                eprintln!("{e}");
                manifest.push(json!({"path":path,"error":e}));
                continue;
            }
        };
        let stem = format!("prop_{i:04}");
        eprintln!("{}/{} {}", i + 1, rows.len(), r.name);
        match studio.pack(r) {
            Ok(bytes) => {
                let file = format!("{stem}.zip");
                fs::write(dir.join(&file), bytes).map_err(|e| e.to_string())?;
                manifest.push(json!({"path":path,"name":r.name,"material":r.material,"pack":file}));
            }
            Err(e) => {
                failed += 1;
                eprintln!("{}: {e}", r.name);
                manifest.push(json!({"path":path,"name":r.name,"error":e}));
            }
        }
    }
    fs::write(
        dir.join("index.json"),
        serde_json::to_vec_pretty(&manifest).unwrap(),
    )
    .map_err(|e| e.to_string())?;
    if failed > 0 {
        return Err(format!("{failed} objects failed, see index.json"));
    }
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}
fn run() -> Result<(), String> {
    materials::load().map_err(|e| format!("{e:#}"))?;
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    let mut studio = Studio::default();
    match args.as_slice() {
        [] => serve(8371),
        [cmd, rest @ ..] if cmd=="solvers" => materials::solver::command(rest).map_err(|e| format!("{e:#}")),
        [cmd, rest @ ..] if cmd=="materials" => materials::command(rest).map_err(|e| format!("{e:#}")),
        [cmd] if cmd=="agent-worker" => {
            // Exit even if a client forcibly kills the MCP bridge.
            std::thread::spawn(|| {
                let _ = std::io::copy(&mut std::io::stdin(), &mut std::io::sink());
                std::process::exit(0);
            });
            serve(0)
        }
        [cmd, port] if cmd == "serve" => serve(
            port.parse().map_err(|_| "Expected a port number")?,
        ),
        [cmd,input,out] if matches!(cmd.as_str(),"water"|"water-pack"|"water-unreal")=>{
            let r=match water::presets().into_iter().find(|r|json!(r.kind)==input.to_lowercase()){
                Some(r)=>r,
                None=>serde_json::from_slice::<Water>(&fs::read(input).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?,
            };
            if cmd!="water"{
                return fs::write(out,r.bank(cmd=="water-unreal")?).map_err(|e|e.to_string())
            }
            let (wav, mut info)=r.render()?;
            info.as_object_mut().unwrap().remove("events");
            eprintln!("{info}");
            fs::write(out,wav).map_err(|e|e.to_string())
        }
        [cmd,file] if cmd=="measure"=>{
            let bytes=fs::read(file).map_err(|e|format!("{file}: {e}"))?;
            let peaks=soundlab_physics::measure::wav(&bytes).map_err(|e|format!("{e:#}"))?;
            println!("{}",serde_json::to_string_pretty(&peaks).unwrap());
            Ok(())
        }
        [cmd,text,out] if cmd=="describe"=>{
            let recipe=words::describe(&library()[0],text)?;
            fs::write(out,serde_json::to_vec_pretty(&recipe).unwrap()).map_err(|e|e.to_string())
        }
        [cmd] if cmd == "list" => {
            for r in library() {
                println!("{}", r.name)
            }
            Ok(())
        }
        [cmd,input,out] if cmd=="scene"=>{
            let entries=read_scene(input)?;
            fs::write(out,studio.unreal_scene(&entries)?).map_err(|e|e.to_string())
        }
        [cmd, input, out] if cmd == "batch" => batch(&mut studio, input, out),
        [cmd, input, out] if ["hit", "pack", "recipe", "usd", "ir","unreal"].contains(&cmd.as_str()) => {
            let mut objects = inputs(input)?;
            if objects.len() != 1 {
                return Err("Use batch for multi-object scenes".into());
            }
            let r = objects.remove(0);
            r.validate()?;
            let bytes = match cmd.as_str() {
                "hit" => {
                    let (bytes, info) = studio.render(&r)?;
                    eprintln!("{info}");
                    bytes
                }
                "unreal"=>studio.unreal(&r)?,
                "pack" => studio.pack(&r)?,
                "ir" => impulse(&r)?,
                "usd" => usd::write(&r).map_err(|e| format!("{e:#}"))?.into_bytes(),
                _ => serde_json::to_vec_pretty(&r).unwrap(),
            };
            fs::write(out, bytes).map_err(|e| e.to_string())
        }
        _ => Err(
            "studio [serve PORT | list | water|water-pack|water-unreal PRESET_OR_JSON OUTPUT | describe TEXT FILE | measure WAV | recipe|hit|pack|unreal|usd|ir|scene|batch NAME_OR_FILE OUTPUT]".into(),
        ),
    }
}

// Serve only the generated listening pages and example archives. Keep local
// recordings, private research data and arbitrary working files out of reach.
const EXAMPLES: [(&str, &str, &str); 8] = [
    ("/gait", "test-artifacts/gait-web.html", "text/html; charset=utf-8"),
    ("/interactions", "test-artifacts/interactions.html", "text/html; charset=utf-8"),
    ("/footsteps", "test-artifacts/footsteps.html", "text/html; charset=utf-8"),
    ("/game", "test-artifacts/game.html", "text/html; charset=utf-8"),
    ("/takes", "test-artifacts/takes.html", "text/html; charset=utf-8"),
    ("/listen", "test-artifacts/listening/index.html", "text/html; charset=utf-8"),
    ("/Soundlab-WAV.zip", "test-artifacts/Soundlab-WAV.zip", "application/zip"),
    ("/Soundlab-Unreal.zip", "test-artifacts/Soundlab-Unreal.zip", "application/zip"),
];

const JSON: &str = "application/json";
type Reply = (&'static str, Vec<u8>, Option<String>);
fn route(req: &mut Request, s: &mut Studio) -> Result<Reply, String> {
    let mut path = req.url().to_owned();
    if matches!(req.method(), Method::Get | Method::Head) {
        let clean=path.split('?').next().unwrap().trim_end_matches('/');
        if clean=="/gait.mp3" {
            let mp3=fs::read("test-artifacts/gait-audio/comparison.mp3").map_err(|_|"MP3 unavailable".to_string())?;
            return Ok(("audio/mpeg",mp3,None));
        }
        if clean=="/gait" || clean=="/gait.wav" || clean.starts_with("/gait-audio/") {
            path=clean.to_owned();
        }
        if path=="/gait.wav" || path.starts_with("/gait-audio/") {
            let name=path.strip_prefix("/gait-audio/").unwrap_or("walk.oak.trainer.both.boost.wav");
            let (stem,mime)=if let Some(stem)=name.strip_suffix(".mp3"){
                (stem,"audio/mpeg")
            }else if let Some(stem)=name.strip_suffix(".wav"){
                (stem,"audio/wav")
            }else{return Err("Unknown recording".into())};
            if name.len()>64 || !stem.bytes().all(|c|c.is_ascii_lowercase()||c==b'.'){
                return Err("Unknown recording".into());
            }
            let wav=fs::read(Path::new("test-artifacts/gait-audio").join(name)).map_err(|_|"Recording unavailable".to_string())?;
            return Ok((mime,wav,None));
        }
        if req.method()==&Method::Head && path!="/gait"{return Err("Unknown operation".into());}
        if let Some(&(_, file, mime)) = EXAMPLES.iter().find(|(route, _, _)| *route == path) {
            let bytes = fs::read(file).map_err(|_| "Build the example desk or game kit first".to_string())?;
            return Ok((mime, bytes, None));
        }
        return match path.as_str() {
            "/" => Ok((
                "text/html; charset=utf-8",
                include_bytes!("../../studio/index.html").to_vec(),
                None,
            )),
            "/water"=>Ok(("text/html; charset=utf-8",include_bytes!("../../studio/water.html").to_vec(),None)),
            "/capture.js" => Ok(("text/javascript", include_bytes!("../../studio/capture.js").to_vec(), None)),
            "/tap-input.js" => Ok(("text/javascript", include_bytes!("../../studio/tap-input.js").to_vec(), None)),
            "/materials.js"=>Ok(("text/javascript",include_bytes!("../../studio/materials.js").to_vec(),None)),
            "/room.js"=>Ok(("text/javascript",include_bytes!("../../studio/room.js").to_vec(),None)),
            "/water.js"=>Ok(("text/javascript",include_bytes!("../../studio/water.js").to_vec(),None)),
            "/water-presets"=>Ok((JSON,json!({"presets":water::presets(),"rooms":words::spaces()}).to_string().into_bytes(),None)),
            "/collection.js"=>Ok(("text/javascript",include_bytes!("../../studio/collection.js").to_vec(),None)),
            "/studio.js" => Ok((
                "text/javascript",
                include_bytes!("../../studio/studio.js").to_vec(),
                None,
            )),
            "/style.css" => Ok((
                "text/css",
                include_bytes!("../../studio/style.css").to_vec(),
                None,
            )),
            "/three.module.js" | "/three.core.js" | "/OrbitControls.js" => {
                let file = if path == "/OrbitControls.js" {
                    "examples/jsm/controls"
                } else {
                    "build"
                };
                let root = env!("CARGO_MANIFEST_DIR");
                Ok((
                    "text/javascript",
                    fs::read(format!("{root}/../node_modules/three/{file}{path}"))
                        .map_err(|_| "Run npm ci first")?,
                    None,
                ))
            }
            "/materials" => {
                let mut presets = serde_json::Map::new();
                for name in materials::names() {
                    let m = soundlab_physics::material::named(name).unwrap();
                    presets.insert(
                        name.into(),
                        json!({"density_kg_m3":m.density,"young_gpa":m.young/1e9,"loss":m.loss}),
                    );
                }
                Ok((JSON, serde_json::to_vec(&presets).unwrap(), None))
            }
            "/v1/examples" => api::examples(),
            "/soundlab-mcp.zip" => api::adapter(),
            "/v1/catalog" => api::catalog(),
            "/api" => {
                let page=include_str!("../../studio/api.html");
                let html=if Path::new("test-artifacts/takes.html").is_file(){
                    page.replace(r#"href="/takes" hidden"#, r#"href="/takes""#)
                }else{page.to_owned()};
                let html=if Path::new("test-artifacts/game.html").is_file(){
                    html.replace(r#"href="/game" hidden"#, r#"href="/game""#)
                }else{html};
                Ok(("text/html; charset=utf-8",html.into_bytes(),None))
            }
            "/agents" => Ok(("text/plain; charset=utf-8", include_bytes!("../../../docs/agents.md").to_vec(),None)),
            "/openapi.json" => Ok((JSON, include_bytes!("../../../docs/openapi.json").to_vec(),None)),
            "/library" => Ok((
                JSON,
                json!({"controls":soundlab_physics::studio::CONTROLS,"examples":EXAMPLES.iter().filter(|(_, file, _)| Path::new(file).is_file()).map(|item|item.0).collect::<Vec<_>>(),"rooms":words::spaces(),"recipes":library(),"materials":materials::names(),"material_defaults":materials::defaults(),"contacts":STRIKERS})
                    .to_string()
                    .into_bytes(),
                None,
            )),
            _ => Err("Unknown page".into()),
        };
    }
    let binary=matches!(path.as_str(), "/import-usd"|"/import-gltf"|"/measure"|"/v1/measure"|"/v1/import/usd"|"/v1/import/gltf");
    let expected=if binary {"application/octet-stream"}else{JSON};
    if req.method() != &Method::Post
        || !req.headers().iter().any(|h| {
            h.field.equiv("Content-Type")
                && h.value.as_str().split(';').next().unwrap_or("").trim().eq_ignore_ascii_case(expected)
        })
    {
        return Err(format!("POST with Content-Type {expected}"));
    }
    let mut bytes = Vec::new();
    req.as_reader()
        .take(16_777_217)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > 16_777_216 {
        return Err("Recipe exceeds 16 MiB".into());
    }
    if path.starts_with("/v1/"){return api::post(&path,&bytes,s)}
    if matches!(path.as_str(),"/water-pack"|"/water-unreal"){
        let r:Water=serde_json::from_slice(&bytes).map_err(|e|e.to_string())?;
        return Ok(("application/zip",r.bank(path=="/water-unreal")?,None))
    }
    if path == "/water" {
        let r: Water = serde_json::from_slice(&bytes).map_err(|e|e.to_string())?;
        let (wav,mut info)=r.render()?;
        // Compact the event sample to keep response headers small.
        for event in info["events"].as_array_mut().unwrap(){
            *event=json!([(event[0].as_f64().unwrap()*1000.).round() as u32,event[1].as_f64().unwrap().round() as u32]);
        }
        return Ok(("audio/wav",wav,Some(info.to_string())));
    }
    if matches!(path.as_str(),"/room"|"/room-ir"){
        let room:soundlab_physics::room::Room=serde_json::from_slice(&bytes).map_err(|e|e.to_string())?;
        if path=="/room-ir"{return Ok(("audio/wav",room.response_wav()?,None))}
        return Ok((JSON,serde_json::to_vec(&room.arrivals()?).unwrap(),None))
    }
    if path == "/measure" {
        let peaks = soundlab_physics::measure::wav(&bytes).map_err(|e| format!("{e:#}"))?;
        return Ok((JSON, serde_json::to_vec(&peaks).unwrap(), None));
    }
    if path == "/import-obj" {
        let (name,obj):(String,String)=serde_json::from_slice(&bytes).map_err(|e|e.to_string())?;
        let recipe=usd::labelled(&name,obj);
        recipe.mesh()?;
        return Ok((JSON,serde_json::to_vec(&recipe).unwrap(),None))
    }
    if path=="/import-gltf" {
        let rows=gltf::scene(&bytes).map_err(|e|format!("{e:#}"))?;
        return Ok((JSON,serde_json::to_vec(&rows).unwrap(),None))
    }
    if path == "/import-usd" {
        let rows = usd::scene(bytes).map_err(|e| format!("{e:#}"))?;
        return Ok((JSON, serde_json::to_vec(&rows).unwrap(), None));
    }
    if path == "/project" {
        return Ok((JSON, serde_json::to_vec(&project(&bytes)?).unwrap(), None));
    }
    if matches!(path.as_str(), "/scene" | "/scene-wav") {
        let entries: Vec<usd::Entry> = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        return Ok(("application/zip", s.scene_bank(&entries, path == "/scene")?, None));
    }
    if path == "/inspect" {
        let (r, mode): (Recipe, usize) =
            serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        let model = s.inspect(&r, mode)?;
        return Ok((JSON, serde_json::to_vec(&model).unwrap(), None));
    }
    if path == "/reshape" {
        let (r,dims):(Recipe,Option<[Option<f64>;3]>)=serde_json::from_slice(&bytes).map_err(|e|e.to_string())?;
        return Ok((JSON,serde_json::to_vec(&r.reshape(dims)?).unwrap(),None));
    }
    if path == "/describe" {
        let (r, text): (Recipe, String) =
            serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        let next = words::describe(&r, &text)?;
        return Ok((JSON, serde_json::to_vec(&next).unwrap(), None));
    }
    if path == "/wall" {
        let (recipe, mass): (Recipe, f64) =
            serde_json::from_slice(&bytes).map_err(|e| format!("Invalid mass: {e}"))?;
        let result = recipe.fit_wall(mass)?;
        return Ok((JSON, result.to_string().into_bytes(), None));
    }
    if path == "/compare-peaks" {
        let (recipe, peaks, anchor): (Recipe, Vec<soundlab_physics::measure::Peak>, Option<usize>) =
            serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        let report = s.compare_peaks(&recipe, &peaks, anchor)?;
        return Ok((JSON, report.to_string().into_bytes(), None));
    }
    if path == "/fit" {
        let (recipe, measurement) =
            serde_json::from_slice(&bytes).map_err(|e| format!("Invalid measurement: {e}"))?;
        let fit = s.fit(&recipe, &measurement)?;
        return Ok((JSON, serde_json::to_vec(&fit).unwrap(), None));
    }
    let r: Recipe = serde_json::from_slice(&bytes).map_err(|e| format!("Invalid recipe: {e}"))?;
    match path.as_str() {
        "/usd" => Ok((
            "text/plain",
            usd::write(&r).map_err(|e| format!("{e:#}"))?.into_bytes(),
            None,
        )),
        "/ir" => Ok(("audio/wav", impulse(&r)?, None)),
        "/check-mesh" => Ok((JSON, serde_json::to_vec(&r.check_mesh()?).unwrap(), None)),
        "/mesh" => Ok((JSON, serde_json::to_vec(&r.mesh()?).unwrap(), None)),
        "/hit" => {
            let (wav, info) = s.render(&r)?;
            Ok(("audio/wav", wav, Some(info.to_string())))
        }
        "/unreal" => Ok(("application/zip", s.unreal(&r)?, None)),
        "/pack" => Ok(("application/zip", s.pack(&r)?, None)),
        _ => Err("Unknown operation".into()),
    }
}
fn api_error(status:u16,code:&str,message:&str)->Response<std::io::Cursor<Vec<u8>>> {
    let body=json!({"error":{"code":code,"message":message,"retryable":status==503}});
    Response::from_data(body.to_string().into_bytes())
        .with_header(Header::from_bytes("Content-Type",JSON).unwrap())
        .with_status_code(status)
}
#[path="studio/gait_audio.rs"]
mod gait_audio;
fn respond(mut req: Request, s: &mut Studio) {
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| route(&mut req, s)))
        .unwrap_or_else(|_| Err("Could not solve this mesh".into()));
    let header = |name: &str, value: &str| Header::from_bytes(name, value).unwrap();
    let response = match result {
        Ok((kind, data, meta)) => {
            let mut response = if matches!(kind,"audio/wav"|"audio/mpeg") && matches!(req.method(),Method::Get|Method::Head){
                gait_audio::response(&req,data,kind)
            } else {
                Response::from_data(data).with_header(header("Content-Type", kind))
            };
            if let Some(info) = meta {
                response.add_header(header("X-Soundlab", &info))
            }
            response
        }
        Err(msg) if req.url().starts_with("/v1/") => api_error(400,"invalid_request",&msg),
        Err(msg) => Response::from_string(msg).with_status_code(400),
    };
    let _ = req.respond(response.with_header(header("Cache-Control", "no-store")));
}

// Keep low-latency editing and auditioning available during batch bakes.
// Each worker owns its own Studio instance. Only the two solve workers
// populate their caches. All parallel solves share the global Rayon pool.
fn lane(req: &Request) -> usize {
    match req.url() {
        "/v1/game" | "/v1/scene" | "/v1/variations" | "/v1/bank" | "/v1/unreal" | "/scene" | "/scene-wav" | "/pack" | "/unreal" | "/water-pack" | "/water-unreal" => 2,
        "/v1/resize" | "/v1/fit" | "/v1/compare-peaks" | "/v1/inspect" | "/v1/render" | "/v1/ir" | "/hit" | "/inspect" | "/fit" | "/compare-peaks" | "/water" if req.method() == &Method::Post => 1,
        _ => 0,
    }
}

fn serve(port: u16) -> Result<(), String> {
    use std::sync::mpsc::{sync_channel, TrySendError};
    let addr = format!("127.0.0.1:{port}");
    let server = Server::http(&addr).map_err(|e| e.to_string())?;
    let bound=server.server_addr();
    if port==0 {println!("http://{bound}");}
    eprintln!("Soundlab at http://{bound}");
    std::thread::scope(|scope| {
        let workers = [32, 8, 4].map(|capacity| {
            let (tx, rx) = sync_channel(capacity);
            scope.spawn(move || {
                let mut studio = Studio::default();
                for req in rx {
                    respond(req, &mut studio);
                }
            });
            tx
        });
        for req in server.incoming_requests() {
            if let Err(TrySendError::Full(req) | TrySendError::Disconnected(req)) =
                workers[lane(&req)].try_send(req)
            {
                let message="Studio is busy. Try again shortly.";
                let response=if req.url().starts_with("/v1/"){
                    api_error(503,"busy",message).with_header(Header::from_bytes("Retry-After","2").unwrap())
                }else{Response::from_string(message).with_status_code(503)};
                let _=req.respond(response);
            }
        }
    });
    Ok(())
}
