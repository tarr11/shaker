//! Offline impact Foley. Input is the editable contact list from clients/blender.
use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use soundlab_physics::{
    eigen::Options,
    material,
    render::{self, AIR, Object, RATE, Strike, Striker},
    solid::solid_modes,
    voxel::Voxels,
};
use std::{collections::HashMap, env, f64::consts::PI, fs::File, io::BufReader};

type Vec3 = [f64; 3];
#[derive(Deserialize)]
struct Shot {
    fps: f64,
    camera: Vec<Camera>,
    panels: HashMap<String, Panel>,
    impacts: Vec<Impact>,
}
#[derive(Deserialize)]
struct Camera {
    position: Vec3,
    right: Vec3,
}
#[derive(Deserialize)]
struct Panel {
    material: String,
    origin: Vec3,
    size: Vec3,
    // Triangle coordinates are in metres relative to origin, with world axes.
    triangles: Option<Vec<[Vec3; 3]>>,
}
#[derive(Deserialize)]
struct Impact {
    time: f64,
    position: Vec3,
    panel: String,
    speed: f64,
    radius: f64,
    normal: Option<Vec3>,
    volume: Option<f64>,
    material: String,
}

fn sub(a: Vec3, b: Vec3) -> Vec3 {
    std::array::from_fn(|i| a[i] - b[i])
}
fn dot(a: Vec3, b: Vec3) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
fn distance(d: Vec3) -> f64 {
    dot(d, d).sqrt().max(0.01)
}

fn solve(panel: &Panel) -> Result<Object> {
    let mat = material::named(&panel.material).context("Unknown panel material")?;
    let size = panel.size;
    ensure!(
        size.iter().all(|x| (0.001..=10.).contains(x)),
        "Panel size outside 1 mm–10 m"
    );
    let grid = if let Some(triangles) = &panel.triangles {
        ensure!(
            !triangles.is_empty() && triangles.len() <= 100_000,
            "Invalid triangle count"
        );
        for v in triangles.iter().flatten() {
            ensure!(
                (0..3).all(|k| (-1e-6..=size[k] + 1e-6).contains(&v[k])),
                "Triangle outside bounds"
            );
        }
        // Bound both the cost of filling the surface and the modal solve.
        let mut h = size.into_iter().fold(0., f64::max) / 32.;
        while size
            .iter()
            .map(|a| (a / h).ceil() as usize)
            .product::<usize>()
            > 1400
        {
            h *= 1.05;
        }
        let grid = Voxels::from_closed_surface(triangles.as_flattened().as_flattened(), h, 4, 0.1);
        ensure!(
            grid.cells.len() >= 8 && grid.discarded_fraction < 0.05,
            "Use one closed, connected solid mesh thick enough for voxelization"
        );
        grid
    } else {
        // Aim for two cells through the thickness. Bound solve cost for larger plates.
        let h = (size[2] / 2.).max(size[0].max(size[1]) / 24.);
        let [x, y, z] = size.map(|a| (a / h).round().max(1.) as usize);
        ensure!(
            x * y * z <= 1400 && x >= 3 && y >= 3,
            "Use a flat rectangular panel"
        );
        Voxels::block(x, y, z, h)
    };
    let solid = solid_modes(
        &grid,
        &mat,
        &Options {
            count: 32,
            max_hz: 20000.,
            ..Default::default()
        },
    )
    .map_err(anyhow::Error::msg)?;
    ensure!(!solid.modes.is_empty(), "No audible modes");
    let (centre, mass) = render::centre_of_mass(&solid.nodes, &solid.node_mass);
    let modes = solid.modes.into_iter().map(|m| (m.hz, m.shape)).collect();
    Ok(Object::new(
        solid.nodes,
        solid.faces,
        centre,
        mass,
        mat,
        modes,
        &AIR,
    ))
}

fn main() -> Result<()> {
    soundlab_physics::studio::materials::load()?;
    let mut args = env::args().skip(1);
    let shot: Shot = serde_json::from_reader(BufReader::new(File::open(
        args.next().context("Expected shot.json")?,
    )?))?;
    let output = args.next().context("Expected output.wav")?;
    ensure!(
        (1.0..=240.).contains(&shot.fps)
            && !shot.camera.is_empty()
            && shot.camera.len() as f64 <= 600. * shot.fps,
        "Invalid shot duration or frame rate"
    );
    let mut mix = vec![[0.; 2]; (shot.camera.len() as f64 * RATE / shot.fps).round() as usize];
    let mut objects = HashMap::new();
    for e in &shot.impacts {
        let p = shot.panels.get(&e.panel).context("Unknown panel")?;
        if !objects.contains_key(&e.panel) {
            objects.insert(&e.panel, solve(p)?);
        }
        let body = &objects[&e.panel];
        ensure!(
            (0.001..=1.).contains(&e.radius) && (0.001..=30.).contains(&e.speed) && e.time >= 0.,
            "Invalid impact"
        );
        let mat = material::named(&e.material).context("Unknown striker material")?;
        let cam = shot
            .camera
            .get((e.time * shot.fps).round() as usize)
            .context("Impact outside shot")?;
        let range = distance(sub(cam.position, e.position));
        let start = ((e.time + range / AIR.speed) * RATE).round() as usize;
        let normal = e.normal.unwrap_or([0., 0., 1.]);
        ensure!(
            (dot(normal, normal) - 1.).abs() < 0.001,
            "Expected unit contact normal"
        );
        let volume = e.volume.unwrap_or(4. * PI * e.radius.powi(3) / 3.);
        ensure!(
            volume.is_finite() && volume > 0. && volume <= 10.,
            "Invalid striker volume"
        );
        let hit = render::strike(
            body,
            &Strike {
                node: body.nearest_surface_node(sub(e.position, p.origin)),
                striker: Striker {
                    material: mat,
                    mass: volume * mat.density,
                    radius: e.radius,
                },
                listener: sub(cam.position, p.origin),
                speed: e.speed,
                seconds: 2.,
                direction: Some(normal.map(|x| -x)),
                substeps: 16,
                max_contact: 0.03,
            },
            &AIR,
        );
        eprintln!(
            "{:.3}s {} {:.2} m/s {:.2} ms contact",
            e.time, e.panel, e.speed, hit.contact_ms
        );
        // Shaker computes pressure at the camera at contact. Follow camera motion
        // through the ring using equal-power stereo and relative distance gain.
        for (i, (frame, sample)) in mix.iter_mut().skip(start).zip(hit.audio).enumerate() {
            let t = (start + i) as f64 * shot.fps / RATE;
            let j = t.floor() as usize;
            let a = &shot.camera[j];
            let b = &shot.camera[(j + 1).min(shot.camera.len() - 1)];
            let interp =
                |x: Vec3, y: Vec3| std::array::from_fn(|k| x[k] + (y[k] - x[k]) * t.fract());
            let d = sub(e.position, interp(a.position, b.position));
            let r = distance(d);
            let pan = (dot(d, interp(a.right, b.right)) / r).clamp(-1., 1.);
            let angle = (pan + 1.) * PI / 4.;
            let v = sample * range / r;
            ensure!(v.is_finite(), "Unstable contact");
            frame[0] += v * angle.cos();
            frame[1] += v * angle.sin();
        }
    }
    let peak = mix.iter().flatten().map(|v| v.abs()).fold(0., f64::max);
    ensure!(peak > 0., "No audible contacts in shot");
    let mut wav = hound::WavWriter::create(
        output,
        hound::WavSpec {
            channels: 2,
            sample_rate: RATE as u32,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )?;
    let count = mix.len();
    for (i, pair) in mix.into_iter().enumerate() {
        let fade = ((count - i) as f64 / 960.).min(1.);
        for v in pair {
            wav.write_sample((v * fade * 27000. / peak).round() as i16)?;
        }
    }
    wav.finalize()?;
    Ok(())
}
