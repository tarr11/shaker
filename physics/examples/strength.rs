//! Internal RealImpact comparison. Driven by research/props/rust-strength.mjs.
//! The measurement unit is an impulse response per unit hammer impulse.
//! No level correction or measured spectrum is applied to the model.
use anyhow::{Context, Result, ensure};
use rayon::prelude::*;
use rustfft::{FftPlanner, num_complex::Complex};
use serde::Deserialize;
use serde_json::json;
use soundlab_physics::{
    eigen::Options,
    material, obj,
    render::{self, AIR, Object, RATE},
    solid::solid_modes,
    voxel::{Fill, Voxels},
};
use std::{
    f64::consts::{PI, TAU},
    fs, io,
};
type Point = [f64; 3];
const N: usize = 1 << 17;
#[derive(Deserialize)]
struct Experiment {
    obj: String,
    cube_mm: f64,
    material: String,
    loss: f64,
    fit: [f64; 2],
    hits: Vec<Hit>,
    #[serde(default)]
    interpolate: bool,
}
#[derive(Deserialize)]
struct Hit {
    xyz: Point,
    listeners: Vec<Point>,
    peaks: Vec<Peak>,
}
#[derive(Deserialize)]
struct Peak {
    hz: f64,
    db: f64,
    t60: Option<f64>,
}

fn direction(p: Point, tris: &[f64]) -> Result<Point> {
    let mut closest = f64::INFINITY;
    let mut normal = None;
    for tri in tris.chunks_exact(9) {
        let d = (0..3)
            .map(|i| (p[i] - (tri[i] + tri[i + 3] + tri[i + 6]) / 3.).powi(2))
            .sum::<f64>();
        if d >= closest {
            continue;
        }
        let u: Point = std::array::from_fn(|i| tri[i + 3] - tri[i]);
        let v: Point = std::array::from_fn(|i| tri[i + 6] - tri[i]);
        let n: Point = std::array::from_fn(|i| {
            let (j, k) = ((i + 1) % 3, (i + 2) % 3);
            u[j] * v[k] - u[k] * v[j]
        });
        let len = n.iter().map(|a| a * a).sum::<f64>().sqrt();
        if len > 1e-16 {
            closest = d;
            normal = Some(n.map(|x| x / len));
        }
    }
    normal.context("No nondegenerate face near strike")
}
fn decay(o: &Object, j: usize) -> f64 {
    let m = &o.modes[j];
    PI * m.hz * o.material.loss + m.radiation_decay
}

// Closest point on a voxel exterior face with bilinear shape functions.
// Intended for axis-aligned square elements only.
fn patch(o: &Object, p: Point) -> Vec<(usize, f64)> {
    let mut best = f64::INFINITY;
    let mut result = vec![];
    for q in &o.faces {
        let [a, b, _, d] =
            q.map(|i| std::array::from_fn::<_, 3, _>(|k| o.nodes[3 * i as usize + k]));
        let parameter = |b: Point| {
            let dot = (0..3).map(|k| (p[k] - a[k]) * (b[k] - a[k])).sum::<f64>();
            let len = (0..3).map(|k| (b[k] - a[k]).powi(2)).sum::<f64>();
            (dot / len).clamp(0., 1.)
        };
        let u = parameter(b);
        let v = parameter(d);
        let ds = (0..3)
            .map(|k| (a[k] + u * (b[k] - a[k]) + v * (d[k] - a[k]) - p[k]).powi(2))
            .sum::<f64>();
        if ds < best {
            best = ds;
            result = q
                .iter()
                .zip([(1. - u) * (1. - v), u * (1. - v), u * v, (1. - u) * v])
                .map(|(&n, w)| (n as usize, w))
                .collect();
        }
    }
    result
}

fn spectrum(o: &Object, nodes: &[(usize, f64)], normal: Point, listeners: &[Point]) -> Vec<f64> {
    let fft = FftPlanner::new().plan_fft_forward(N);
    let window = (0..N)
        .map(|i| 0.5 + 0.5 * (PI * i as f64 / N as f64).cos())
        .collect::<Vec<_>>();
    let spectra: Vec<_> = listeners
        .par_iter()
        .map(|&listener| {
            let (re, im) = o.radiation(listener, &AIR);
            let mut x = vec![Complex::new(0., 0.); N];
            for (j, m) in o.modes.iter().enumerate() {
                let w = TAU * m.hz;
                let a = decay(o, j);
                let phi = nodes
                    .iter()
                    .map(|&(node, weight)| {
                        weight
                            * (0..3)
                                .map(|k| normal[k] * m.shape[3 * node + k])
                                .sum::<f64>()
                    })
                    .sum::<f64>();
                // Unit impulse, lightly damped acceleration. Same observation window
                // and microphone locations as the measured mean power spectrum.
                let step = Complex::from_polar((-a / RATE).exp(), w / RATE);
                let mut z = Complex::new(re[j], im[j]) * (-phi * w);
                for sample in x.iter_mut().take((16. * RATE / a).ceil() as usize) {
                    sample.re += z.im;
                    z *= step;
                }
            }
            for (v, weight) in x.iter_mut().zip(&window) {
                v.re *= weight
            }
            fft.process(&mut x);
            x[..N / 2].iter().map(|v| v.norm_sqr()).collect::<Vec<_>>()
        })
        .collect();
    let mut power = vec![0.; N / 2];
    for row in spectra {
        for (out, p) in power.iter_mut().zip(row) {
            *out += p / listeners.len() as f64
        }
    }
    power
}

fn main() -> Result<()> {
    let e: Experiment = serde_json::from_reader(io::stdin())?;
    ensure!(
        (1.5..=10.).contains(&e.cube_mm) && e.loss > 0. && e.loss < 1.,
        "Check cube and loss"
    );
    let tris = obj::read_triangles(&fs::read_to_string(&e.obj)?).map_err(anyhow::Error::msg)?;
    let vox = Voxels::from_surface(&tris, e.cube_mm / 1000., 3, Fill::Enclosed, 0.1);
    let mut mat = material::named(&e.material).context("Unknown material")?;
    let solution = solid_modes(&vox, &mat, &Options::default()).map_err(anyhow::Error::msg)?;
    ensure!(solution.modes.len() >= 2, "Need two modes");
    let scale = (e.fit[0] + e.fit[1]) / (solution.modes[0].hz + solution.modes[1].hz);
    mat.young *= scale * scale;
    mat.loss = e.loss;
    let (centre, mass) = render::centre_of_mass(&solution.nodes, &solution.node_mass);
    let modes = solution
        .modes
        .into_iter()
        .filter(|m| m.hz * scale < 0.48 * RATE)
        .map(|m| (m.hz * scale, m.shape))
        .collect();
    let o = Object::new(
        solution.nodes,
        solution.faces,
        centre,
        mass,
        mat,
        modes,
        &AIR,
    );
    let mut rows = vec![];
    for (hit, h) in e.hits.iter().enumerate() {
        ensure!(!h.listeners.is_empty(), "Missing receivers");
        let normal = direction(h.xyz, &tris)?;
        let nodes = if e.interpolate {
            patch(&o, h.xyz)
        } else {
            vec![(o.nearest_surface_node(h.xyz), 1.)]
        };
        let power = spectrum(&o, &nodes, normal, &h.listeners);
        for p in &h.peaks {
            if !(20.0..13000.).contains(&p.hz) {
                continue;
            }
            let bin = p.hz * N as f64 / RATE;
            let (lo, hi) = (
                (bin * 0.985).round() as usize,
                (bin * 1.015).round() as usize,
            );
            let peak = (lo..=hi)
                .max_by(|&i, &j| power[i].total_cmp(&power[j]))
                .unwrap();
            let hz = peak as f64 * RATE / N as f64;
            let (j, m) = o
                .modes
                .iter()
                .enumerate()
                .min_by(|(_, x), (_, y)| (x.hz - hz).abs().total_cmp(&(y.hz - hz).abs()))
                .context("No modes")?;
            rows.push(
                json!({"hit":hit,"measured_hz":p.hz,"measured_db":p.db,"measured_t60":p.t60,
        "predicted_hz":hz,"predicted_db":10.*power[peak].max(1e-300).log10(),
        "mode_hz":m.hz,"mode_t60":1000f64.ln()/decay(&o,j),"edge":peak==lo||peak==hi}),
            );
        }
    }
    println!(
        "{}",
        json!({"cube_mm":e.cube_mm,"mass_kg":mass,"loss":e.loss,"young_gpa":mat.young/1e9,"rows":rows})
    );
    Ok(())
}
