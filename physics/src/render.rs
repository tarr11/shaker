//! The sound of a solved object being struck: contact, ring and radiation. Port of `src/impact.js`.
//!
//! 1. Contact: striker and surface press into each other (Hertz, force ∝ compression^1.5, with
//!    Hunt–Crossley loss). The object's modes take part in the contact.
//! 2. Ring: every mode keeps vibrating at its own pitch and dies away at the rate set by the
//!    material's loss factor plus the energy it radiates.
//! 3. Radiation: each outside face is a small source; contributions are summed at the listener with
//!    the right delays (no shadowing by the object itself). The sudden change of velocity of each body
//!    as a whole adds a short click ("acceleration noise").
use crate::material::Material;
use rayon::prelude::*;
use std::f64::consts::PI;

pub const RATE: f64 = 48000.0;

#[derive(Clone, Copy, Debug)]
pub struct Air {
    pub density: f64,
    pub speed: f64,
}
pub const AIR: Air = Air {
    density: 1.2,
    speed: 343.0,
};

type V = [f64; 3];
fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn norm(a: V) -> f64 {
    dot(a, a).sqrt()
}

pub struct Face {
    pub centre: V,
    pub normal: V,
    pub area: f64,
}

pub struct RenderMode {
    /// Structural loss factor, optionally weighted by layer strain energy.
    pub loss: f64,
    pub hz: f64,
    /// Displacement per node (x, y, z), mass-normalised.
    pub shape: Vec<f64>,
    /// Outward motion of each face's centre.
    pub un: Vec<f64>,
    /// Decay rate (1/s) from the energy the mode radiates as sound.
    pub radiation_decay: f64,
}

/// A solved object ready to be struck.
pub struct Object {
    pub nodes: Vec<f64>,
    pub faces: Vec<[u32; 4]>,
    pub face: Vec<Face>,
    pub normals: Vec<V>,
    pub material: Material,
    pub modes: Vec<RenderMode>,
    pub centre: V,
    pub mass: f64,
    pub volume: f64,
    pub radius: f64,
}

impl Object {
    /// `modes`: (hz, shape) pairs. `centre` and `mass` are the object's centre of mass and total mass.
    pub fn new(
        nodes: Vec<f64>,
        faces: Vec<[u32; 4]>,
        centre: V,
        mass: f64,
        material: Material,
        modes: Vec<(f64, Vec<f64>)>,
        air: &Air,
    ) -> Object {
        let nn = nodes.len() / 3;
        let p = |i: u32| -> V {
            [
                nodes[3 * i as usize],
                nodes[3 * i as usize + 1],
                nodes[3 * i as usize + 2],
            ]
        };
        let face: Vec<Face> = faces
            .iter()
            .map(|q| {
                let [a, b, c, d] = q.map(p);
                let n = cross(sub(c, a), sub(d, b));
                let l = norm(n);
                Face {
                    centre: [0, 1, 2].map(|k| (a[k] + b[k] + c[k] + d[k]) / 4.0),
                    normal: n.map(|v| v / l),
                    area: l / 2.0,
                }
            })
            .collect();
        let mut normals = vec![[0.0; 3]; nn];
        let mut volume = 0.0;
        for (q, f) in faces.iter().zip(&face) {
            volume += f.area * dot(sub(f.centre, centre), f.normal) / 3.0;
            for &i in q {
                for k in 0..3 {
                    normals[i as usize][k] += f.area * f.normal[k];
                }
            }
        }
        for v in &mut normals {
            let l = norm(*v).max(1e-30);
            *v = v.map(|x| x / l);
        }
        let modes = modes
            .into_par_iter()
            .map(|(hz, shape)| {
                let un = faces
                    .iter()
                    .zip(&face)
                    .map(|(q, f)| {
                        q.iter()
                            .map(|&i| {
                                dot(
                                    [
                                        shape[3 * i as usize],
                                        shape[3 * i as usize + 1],
                                        shape[3 * i as usize + 2],
                                    ],
                                    f.normal,
                                )
                            })
                            .sum::<f64>()
                            / 4.0
                    })
                    .collect();
                RenderMode {
                    loss: material.loss,
                    hz,
                    shape,
                    un,
                    radiation_decay: 0.0,
                }
            })
            .collect();
        let volume = volume.abs();
        let mut obj = Object {
            nodes,
            faces,
            face,
            normals,
            material,
            modes,
            centre,
            mass,
            volume,
            radius: (3.0 * volume / (4.0 * PI)).cbrt(),
        };
        obj.update_radiation(air);
        obj
    }

    pub(crate) fn update_radiation(&mut self, air: &Air) {
        let centre = self.centre;
        // Radiation damping: power through a far sphere, sampled in 20 directions.
        let (dirs, far) = (20, 10.0);
        let mut sum = vec![0.0; self.modes.len()];
        for i in 0..dirs {
            let z = 1.0 - 2.0 * (i as f64 + 0.5) / dirs as f64;
            let rr = (1.0 - z * z).sqrt();
            let a = i as f64 * 2.399963;
            let (re, im) = self.radiation(
                [
                    centre[0] + far * rr * a.cos(),
                    centre[1] + far * rr * a.sin(),
                    centre[2] + far * z,
                ],
                air,
            );
            for n in 0..sum.len() {
                sum[n] += (re[n] * re[n] + im[n] * im[n]) / dirs as f64;
            }
        }
        for (m, s) in self.modes.iter_mut().zip(sum) {
            let w = 2.0 * PI * m.hz;
            m.radiation_decay = 2.0 * PI * far * far * w * w * s / (air.density * air.speed);
        }
    }

    /// Pressure at the listener per unit modal acceleration, for every mode (real and imaginary parts).
    pub fn radiation(&self, listener: V, air: &Air) -> (Vec<f64>, Vec<f64>) {
        let geo: Vec<(f64, f64)> = self
            .face
            .iter()
            .map(|f| {
                let r = norm(sub(listener, f.centre));
                (r, air.density * f.area / (4.0 * PI * r))
            })
            .collect();
        self.modes
            .par_iter()
            .map(|m| {
                let k = 2.0 * PI * m.hz / air.speed;
                let (mut a, mut b) = (0.0, 0.0);
                for (e, &(r, g)) in geo.iter().enumerate() {
                    let v = g * m.un[e];
                    a += v * (k * r).cos();
                    b -= v * (k * r).sin();
                }
                (a, b)
            })
            .unzip()
    }

    /// Interior grid nodes have no normal and cannot receive a surface strike.
    pub fn nearest_surface_node(&self, point: V) -> usize {
        self.normals
            .iter()
            .enumerate()
            .filter(|(_, normal)| dot(**normal, **normal) > 0.5)
            .map(|(i, _)| i)
            .min_by(|&a, &b| {
                let distance = |i: usize| {
                    norm(sub(
                        [
                            self.nodes[3 * i],
                            self.nodes[3 * i + 1],
                            self.nodes[3 * i + 2],
                        ],
                        point,
                    ))
                };
                distance(a).total_cmp(&distance(b))
            })
            .expect("object has an exterior surface")
    }

    pub fn nearest_node(&self, p: V) -> usize {
        (0..self.nodes.len() / 3)
            .min_by(|&a, &b| {
                let d = |i: usize| {
                    norm(sub(
                        [
                            self.nodes[3 * i],
                            self.nodes[3 * i + 1],
                            self.nodes[3 * i + 2],
                        ],
                        p,
                    ))
                };
                d(a).total_cmp(&d(b))
            })
            .unwrap_or(0)
    }

    /// The same object in another material or size without solving again. For a uniform change every
    /// mode keeps its shape: pitches move with √(young/density)/size and amplitudes with 1/√mass.
    /// Poisson's ratio is ignored. Modes above `max_hz` are dropped.
    pub fn retune(&self, material: Material, scale: f64, max_hz: f64, air: &Air) -> Object {
        let m0 = self.material;
        let f = (material.young / material.density / (m0.young / m0.density)).sqrt() / scale;
        let g = (m0.density / material.density).sqrt() / scale.powf(1.5);
        let modes = self
            .modes
            .iter()
            .filter(|m| m.hz * f <= max_hz)
            .map(|m| (m.hz * f, m.shape.iter().map(|v| v * g).collect()))
            .collect();
        let nodes: Vec<f64> = self.nodes.iter().map(|v| v * scale).collect();
        let mass = self.mass * material.density / m0.density * scale.powi(3);

        Object::new(
            nodes,
            self.faces.clone(),
            self.centre.map(|v| v * scale),
            mass,
            material,
            modes,
            air,
        )
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Striker {
    pub material: Material,
    /// Radius of the contact tip (m).
    pub radius: f64,
    /// kg; infinite for a floor or wall.
    pub mass: f64,
}

pub struct Strike {
    pub node: usize,
    pub striker: Striker,
    /// m/s
    pub speed: f64,
    pub listener: V,
    pub seconds: f64,
    /// Into the surface; defaults to against the outward normal.
    pub direction: Option<V>,
    pub substeps: usize,
    pub max_contact: f64,
}

pub struct Hit {
    /// Pressure at the listener (Pa), 48 kHz.
    pub audio: Vec<f64>,
    pub force: Vec<f64>,
    pub contact_ms: f64,
    pub peak_force: f64,
}

/// Two local contact frames. Each inward surface normal points away from
/// the other body in the assembled collision. No tangential friction or spin.
#[derive(Clone, Copy)]
pub struct Contact<'a> {
    pub body: &'a Object,
    pub node: usize,
    pub listener: V,
}

pub struct Collision {
    pub first: Hit,
    pub second_audio: Vec<f64>,
    /// Relative speed after separation. Zero if the contact did not separate.
    pub rebound: f64,
}

pub fn collide(
    a: Contact,
    b: Contact,
    radius: f64,
    speed: f64,
    seconds: f64,
    air: &Air,
) -> Collision {
    let strike = Strike {
        node: a.node,
        striker: Striker {
            material: b.body.material,
            radius,
            mass: b.body.mass,
        },
        speed,
        listener: a.listener,
        seconds,
        direction: None,
        substeps: 16,
        max_contact: 0.04,
    };
    simulate(a.body, &strike, Some(b), air)
}

pub fn strike(obj: &Object, o: &Strike, air: &Air) -> Hit {
    simulate(obj, o, None, air).first
}

pub fn strike_with_rebound(obj: &Object, o: &Strike, air: &Air) -> Collision {
    simulate(obj, o, None, air)
}

fn simulate(obj: &Object, o: &Strike, other: Option<Contact>, air: &Air) -> Collision {
    let subs = o.substeps.max(1);
    let dt = 1.0 / (RATE * subs as f64);
    let node = o.node;
    let nrm = obj.normals[node];
    let d = o.direction.unwrap_or([-nrm[0], -nrm[1], -nrm[2]]);
    let (om, sm) = (obj.material, o.striker.material);
    let estar = 1.0
        / ((1.0 - om.poisson.powi(2)) / om.contact_young
            + (1.0 - sm.poisson.powi(2)) / sm.contact_young);
    let kh = 4.0 / 3.0 * estar * o.striker.radius.sqrt();
    let ms = o.striker.mass;
    let meff = if ms.is_finite() {
        ms * obj.mass / (ms + obj.mass)
    } else {
        obj.mass
    };
    let v0 = o.speed;
    let rest = om.restitution.min(sm.restitution);
    let hc = 1.5 * (1.0 - rest) / v0;
    // Concatenate normal compliances. Every mode sees the same force and
    // both surfaces contribute to the compression and its time derivative.
    let split = obj.modes.len();
    let mut w = Vec::new();
    let mut al = Vec::new();
    let mut phi = Vec::new();
    let mut re = Vec::new();
    let mut im = Vec::new();
    let mut append = |body: &Object, index: usize, dir: V, listener: V| {
        for mode in &body.modes {
            let omega = 2. * PI * mode.hz;
            w.push(omega);
            al.push(mode.loss * omega / 2. + mode.radiation_decay);
            let i = 3 * index;
            phi.push(dot(
                [mode.shape[i], mode.shape[i + 1], mode.shape[i + 2]],
                dir,
            ));
        }
        let (real, imag) = body.radiation(listener, air);
        re.extend(real);
        im.extend(imag);
    };
    append(obj, node, d, o.listener);
    if let Some(b) = other {
        append(
            b.body,
            b.node,
            b.body.normals[b.node].map(|v| -v),
            b.listener,
        );
    }
    let n = w.len();
    let w2: Vec<_> = w.iter().map(|v| v * v).collect();
    let total = (o.seconds * RATE).round() as usize;
    let mut audio = vec![0.0; total];
    let mut second_audio = if other.is_some() {
        vec![0.; total]
    } else {
        Vec::new()
    };
    let mut acc_b = 0.;
    let mut force = vec![0.0; total];
    let (mut q, mut qd) = (vec![0.0; n], vec![0.0; n]);
    // Contact, at `sub` times the audio rate.
    let (mut s, mut sd) = (0.0f64, v0);
    let (mut j, mut acc, mut facc, mut peak) = (0usize, 0.0, 0.0, 0.0f64);
    let (mut contact_steps, mut apart) = (0usize, 0usize);
    let max_steps = (o.max_contact / dt).round() as usize;
    for step in 0..max_steps {
        if j >= total {
            break;
        }
        let (mut u, mut ud) = (0.0, 0.0);
        for k in 0..n {
            u += phi[k] * q[k];
            ud += phi[k] * qd[k];
        }
        let del = s - u;
        let mut f = 0.0;
        if del > 0.0 {
            f = (kh * del * del.sqrt() * (1.0 + hc * (sd - ud))).max(0.0);
            contact_steps += 1;
            apart = 0;
        } else {
            apart += 1;
        }
        peak = peak.max(f);
        sd -= dt * f / meff;
        s += dt * sd;
        let mut p = 0.0;
        for k in 0..n {
            let a = -w2[k] * q[k] - 2.0 * al[k] * qd[k] + phi[k] * f;
            qd[k] += dt * a;
            q[k] += dt * qd[k];
            let pressure = re[k] * a - im[k] * w[k] * qd[k];
            if k < split {
                p += pressure
            } else {
                acc_b += pressure
            }
        }
        acc += p;
        facc += f;
        if (step + 1) % subs == 0 {
            audio[j] = acc / subs as f64;
            if other.is_some() {
                second_audio[j] = acc_b / subs as f64;
                acc_b = 0.;
            }
            force[j] = facc / subs as f64;
            j += 1;
            acc = 0.0;
            facc = 0.0;
            if sd < 0.0 && apart as f64 > subs as f64 * RATE * 0.003 {
                break; // moving apart and out of touch for 3 ms
            }
        }
    }
    // Free ringing, exactly, at the audio rate; modes in parallel, summed.
    let t = 1.0 / RATE;
    let start = j;
    let ring_out = |range: std::ops::Range<usize>, audio: &mut [f64]| {
        let ring: Vec<f64> = range
            .into_par_iter()
            .filter(|&k| re[k].abs() + im[k].abs() > 0.0)
            .fold(
                || vec![0.0; total],
                |mut out, k| {
                    let wd = (w2[k] - al[k] * al[k]).max(1e-9).sqrt();
                    let e = (-al[k] * t).exp();
                    let (c, sn) = ((wd * t).cos(), (wd * t).sin());
                    let (a11, a12) = (e * (c + al[k] / wd * sn), e * sn / wd);
                    let (a21, a22) = (-e * w2[k] / wd * sn, e * (c - al[k] / wd * sn));
                    let (mut x, mut xd) = (q[k], qd[k]);
                    let lim = total.min(start + (13.8 / al[k] * RATE).ceil() as usize); // until −120 dB
                    for out_i in out.iter_mut().take(lim).skip(start) {
                        *out_i += re[k] * (-w2[k] * x - 2.0 * al[k] * xd) - im[k] * w[k] * xd;
                        let nx = a11 * x + a12 * xd;
                        xd = a21 * x + a22 * xd;
                        x = nx;
                    }
                    out
                },
            )
            .reduce(
                || vec![0.0; total],
                |mut a, b| {
                    for (x, y) in a.iter_mut().zip(b) {
                        *x += y;
                    }
                    a
                },
            );
        for (a, r) in audio.iter_mut().zip(ring) {
            *a += r;
        }
    };
    ring_out(0..split, &mut audio);
    if other.is_some() {
        ring_out(split..n, &mut second_audio);
    }
    // Acceleration noise: p = ρR³cosθ/(2rc)·da/dt for a compact sphere, rolled off at c/(2πR).
    let click = |audio: &mut [f64], rad: f64, m: f64, l: V, dir: V| {
        let r = norm(l);
        let cos_t = dot(l, dir) / r;
        if !m.is_finite() {
            return;
        }
        let g = air.density * rad.powi(3) * cos_t / (2.0 * r * air.speed * m);
        let k = 1.0 - (-2.0 * PI * (0.45 * RATE).min(air.speed / (2.0 * PI * rad)) / RATE).exp();
        let (mut lp, mut prev) = (0.0, 0.0);
        for i in 0..j {
            let df = (force[i] - prev) * RATE;
            prev = force[i];
            lp += k * (df - lp);
            audio[i] += g * lp;
        }
    };
    let l = sub(o.listener, obj.centre);
    click(&mut audio, obj.radius, obj.mass, l, d);
    if let Some(b) = other {
        click(
            &mut second_audio,
            b.body.radius,
            ms,
            sub(b.listener, b.body.centre),
            b.body.normals[b.node].map(|v| -v),
        );
    } else {
        click(&mut audio, o.striker.radius, ms, l, d.map(|v| -v));
    }
    Collision {
        second_audio,
        rebound: if apart > 0 { (-sd).max(0.) } else { 0. },
        first: Hit {
            audio,
            force,
            contact_ms: contact_steps as f64 * dt * 1000.0,
            peak_force: peak,
        },
    }
}

/// Pressure that full scale stands for in calibrated files: 20 Pa, 120 dB SPL.
pub const FULL_SCALE_PA: f64 = 20.0;

/// 24-bit mono WAV at 48 kHz with full scale = `FULL_SCALE_PA`, so levels are comparable between files.
pub fn wav24_calibrated(pascals: &[f64]) -> Vec<u8> {
    wav24_channels(pascals, 1)
}
pub(crate) fn wav24_channels(pascals: &[f64], channels: u16) -> Vec<u8> {
    let n = pascals.len() as u32;
    let mut b = Vec::with_capacity(44 + 3 * pascals.len());
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + 3 * n).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&channels.to_le_bytes());
    b.extend_from_slice(&48000u32.to_le_bytes());
    b.extend_from_slice(&(48000u32 * 3 * channels as u32).to_le_bytes());
    b.extend_from_slice(&(3 * channels).to_le_bytes());
    b.extend_from_slice(&24u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&(3 * n).to_le_bytes());
    for &p in pascals {
        let v = ((p / FULL_SCALE_PA).clamp(-1.0, 1.0) * 8388607.0).round() as i32;
        b.extend_from_slice(&v.to_le_bytes()[..3]);
    }
    b
}

/// Long enough for the slowest audible mode to fall by 60 dB (at least `min`, at most `max` seconds).
pub fn ring_seconds(obj: &Object, min: f64, max: f64) -> f64 {
    let mut s: f64 = min;
    for m in &obj.modes {
        if m.hz >= 30.0 {
            s = s.max(6.9 / (m.loss * PI * m.hz + m.radiation_decay));
        }
    }
    (s + 0.05).min(max)
}

/// 16-bit mono WAV at 48 kHz; `gain` maps pascals to full scale.
pub fn wav(samples: &[f64], gain: f64) -> Vec<u8> {
    let n = samples.len();
    let mut b = Vec::with_capacity(44 + 2 * n);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + 2 * n as u32).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&48000u32.to_le_bytes());
    b.extend_from_slice(&96000u32.to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&(2 * n as u32).to_le_bytes());
    for &s in samples {
        b.extend_from_slice(
            &(((s * gain).clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes(),
        );
    }
    b
}

/// Centre of mass and total mass from per-node masses.
pub fn centre_of_mass(nodes: &[f64], node_mass: &[f64]) -> (V, f64) {
    let mut c = [0.0; 3];
    let mut m = 0.0;
    for (i, &w) in node_mass.iter().enumerate() {
        m += w;
        for k in 0..3 {
            c[k] += w * nodes[3 * i + k];
        }
    }
    (c.map(|v| v / m), m)
}
