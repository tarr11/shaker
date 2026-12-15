//! soundlab: command-line front end to the physics core.
//!
//!   soundlab modes <surface.obj> [--cube MM] [--material NAME] [--count N] [--thicken MM] [--parity] [--out FILE.json]
//!
//!   soundlab hit <surface.obj> --at X,Y,Z [--with knuckle|rod|mallet|floor] [--speed M/S] [--cube MM]
//!                [--material NAME] [--thicken MM] [--listener X,Y,Z] [--out FILE.wav]
//!
//! `hit` writes 24-bit audio calibrated so full scale is 20 Pa (120 dB SPL) at the listener, which
//! defaults to 1 m out from the object's centre on the side that is hit.
//!
//! --thicken MM treats the surface as a sheet with that wall thickness; --parity uses the old
//! closed-surface fill (for comparison only).
use soundlab_physics::render::{self, AIR, Object, Strike, Striker};
use soundlab_physics::{
    eigen::Options,
    material, obj,
    solid::solid_modes,
    voxel::{Fill, Voxels},
};
use std::time::Instant;

fn main() {
    if let Err(e) = run() {
        eprintln!("soundlab: {e}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    soundlab_physics::studio::materials::load().map_err(|e| format!("{e:#}"))?;
    let args: Vec<String> = std::env::args().skip(1).collect();
    let flag = |name: &str| {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    match args.first().map(String::as_str) {
        Some("modes") => {
            let path = args.get(1).ok_or("modes needs a surface file")?;
            let cube = flag("--cube").map(|s| s.parse::<f64>()).transpose().map_err(|e| e.to_string())?.unwrap_or(4.0) / 1000.0;
            let mat_name = flag("--material").unwrap_or_else(|| "ceramic".into());
            let mat = material::named(&mat_name).ok_or(format!("unknown material {mat_name}"))?;
            let count = flag("--count").map(|s| s.parse::<usize>()).transpose().map_err(|e| e.to_string())?.unwrap_or(50);
            let text = std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
            let t0 = Instant::now();
            let tris = obj::read_triangles(&text)?;
            let thicken = flag("--thicken").map(|s| s.parse::<f64>()).transpose().map_err(|e| e.to_string())?;
            let vox = if args.iter().any(|a| a == "--parity") {
                Voxels::from_closed_surface(&tris, cube, 3, 0.1)
            } else {
                Voxels::from_surface(&tris, cube, 3, thicken.map_or(Fill::Enclosed, |t| Fill::Thickened(t / 1000.0)), 0.1)
            };
            eprintln!(
                "{} triangles → {} cubes of {} mm, volume {:.0} cm³ ({:.0} g), {:.2} s",
                tris.len() / 9,
                vox.cells.len(),
                cube * 1000.0,
                vox.volume() * 1e6,
                vox.volume() * mat.density * 1000.0,
                t0.elapsed().as_secs_f64()
            );
            let t1 = Instant::now();
            let s = solid_modes(&vox, &mat, &Options { count, ..Default::default() })?;
            eprintln!("{} unknowns, {} modes in {:.1} s", s.unknowns, s.modes.len(), t1.elapsed().as_secs_f64());
            let hz: Vec<String> = s.modes.iter().map(|m| format!("{:.1}", m.hz)).collect();
            println!("{}", hz.join(" "));
            if let Some(out) = flag("--out") {
                std::fs::write(&out, format!("{{\"cube\":{cube},\"material\":\"{mat_name}\",\"mass\":{},\"hz\":[{}]}}", s.mass, hz.join(","))).map_err(|e| format!("{out}: {e}"))?;
            }
            Ok(())
        }
        Some("hit") => {
            let path = args.get(1).ok_or("hit needs a surface file")?;
            let num = |name: &str, default: f64| -> Result<f64, String> { flag(name).map(|s| s.parse::<f64>().map_err(|e| format!("{name}: {e}"))).transpose().map(|v| v.unwrap_or(default)) };
            let point = |name: &str| -> Result<Option<[f64; 3]>, String> {
                flag(name)
                    .map(|s| {
                        let v: Vec<f64> = s.split(',').map(|t| t.trim().parse::<f64>().map_err(|e| format!("{name}: {e}"))).collect::<Result<_, _>>()?;
                        if v.len() == 3 { Ok([v[0], v[1], v[2]]) } else { Err(format!("{name} needs X,Y,Z")) }
                    })
                    .transpose()
            };
            let at = point("--at")?.ok_or("hit needs --at X,Y,Z (metres)")?;
            let cube = num("--cube", 3.0)? / 1000.0;
            let mat_name = flag("--material").unwrap_or_else(|| "ceramic".into());
            let mat = material::named(&mat_name).ok_or(format!("unknown material {mat_name}"))?;
            let with = flag("--with").unwrap_or_else(|| "rod".into());
            let striker = match with.as_str() {
                "knuckle" => Striker { material: material::named("knuckle").unwrap(), radius: 0.012, mass: 0.06 },
                "rod" => Striker { material: material::named("steel").unwrap(), radius: 0.004, mass: 0.02 },
                "mallet" => Striker { material: material::named("rubber").unwrap(), radius: 0.025, mass: 0.15 },
                "floor" => Striker { material: material::named("concrete").unwrap(), radius: 0.01, mass: f64::INFINITY },
                other => return Err(format!("unknown striker {other} (knuckle, rod, mallet, floor)")),
            };
            let speed = num("--speed", 1.0)?;
            let text = std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
            let t0 = Instant::now();
            let tris = obj::read_triangles(&text)?;
            let thicken = flag("--thicken").map(|s| s.parse::<f64>()).transpose().map_err(|e| e.to_string())?;
            let vox = Voxels::from_surface(&tris, cube, 3, thicken.map_or(Fill::Enclosed, |t| Fill::Thickened(t / 1000.0)), 0.1);
            let s = solid_modes(&vox, &mat, &Options { count: 400, max_hz: 20000.0, ..Default::default() })?;
            let (c, m) = render::centre_of_mass(&s.nodes, &s.node_mass);
            let o = Object::new(s.nodes, s.faces, c, m, mat, s.modes.into_iter().map(|m| (m.hz, m.shape)).collect(), &AIR);
            let solved = t0.elapsed().as_secs_f64();
            let node = o.nearest_surface_node(at);
            let nrm = o.normals[node];
            let listener = point("--listener")?.unwrap_or([c[0] + nrm[0], c[1] + nrm[1], c[2] + nrm[2]]);
            let t1 = Instant::now();
            let seconds = render::ring_seconds(&o, 0.3, 8.0);
            let r = render::strike(&o, &Strike { node, striker, speed, listener, seconds, direction: None, substeps: 16, max_contact: 0.04 }, &AIR);
            let peak = r.audio.iter().fold(0.0f64, |a, &b| a.max(b.abs()));
            eprintln!(
                "{} cubes, {} modes up to {:.0} Hz, {:.0} g: solved in {:.1} s; hit in {:.2} s: contact {:.2} ms, peak {:.0} dB SPL{}",
                vox.cells.len(),
                o.modes.len(),
                o.modes.last().map_or(0.0, |m| m.hz),
                o.mass * 1000.0,
                solved,
                t1.elapsed().as_secs_f64(),
                r.contact_ms,
                20.0 * (peak / 2e-5).log10(),
                if peak > render::FULL_SCALE_PA { " (clipped: above 120 dB)" } else { "" }
            );
            let out = flag("--out").unwrap_or_else(|| "hit.wav".into());
            std::fs::write(&out, render::wav24_calibrated(&r.audio)).map_err(|e| format!("{out}: {e}"))?;
            Ok(())
        }
        _ => Err("usage: soundlab modes <surface.obj> [--cube MM] [--material NAME] [--count N] [--thicken MM] [--parity] [--out FILE.json]".into()),
    }
}
