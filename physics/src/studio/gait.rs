//! Reduced stance model. A prescribed leg load drives two compliant shoe
//! patches against a common moving support. Local panel modes are a one-way
//! radiation path, not fed back into the sole or the support.
use super::*;
use crate::render::{Contact, Hit, RATE};
use std::f64::consts::{PI, TAU};

const DT: f64 = 1. / RATE;
fn smooth(x: f64) -> f64 {
    let u = x.clamp(0., 1.);
    u * u * (3. - 2. * u)
}
pub(super) fn uniform(s: &mut u64) -> f64 {
    *s = s
        .wrapping_mul(6364136223846793005)
        .wrapping_add(1442695040888963407);
    (*s >> 11) as f64 / 9007199254740992.
}
fn relief(x: f64, seed: u64) -> f64 {
    let i = x.floor() as i64;
    let noise = |j: i64| {
        let mut s = seed.wrapping_add((j as u64).wrapping_mul(0x9e3779b97f4a7c15));
        uniform(&mut s);
        2. * uniform(&mut s) - 1.
    };
    let a = noise(i);
    a + (noise(i + 1) - a) * smooth(x - i as f64)
}

#[derive(Default)]
struct Patch {
    z: f64,
    v: f64, // downward relative to the unloaded floor
    shear: f64,
    compression: f64,
    work: f64,
    impulse: f64,
    peak_depth: f64,
}

struct Bed {
    x: f64,
    v: f64,
    mass: f64,
    stiffness: f64,
    damper: f64,
}

impl Bed {
    fn advance(&mut self, f: f64) -> f64 {
        let a = (f - self.stiffness * self.x - self.damper * self.v) / self.mass;
        self.v += DT * a;
        self.x += DT * self.v;
        a
    }
}

// Smooth loading at both ends. Walking has two load maxima with a dip at
// mid-stance. Running concentrates support near mid-stance and has flight time.
fn load(u: f64, run: f64) -> f64 {
    let walk = smooth(u / 0.18) * smooth((1. - u) / 0.22) * (1. + 0.17 * (TAU * u).cos());
    let running = (PI * u).sin().powf(1.45);
    walk + (running - walk) * run
}

// A moving patch sees a random spatial profile, not a random time series.
// Each row of tread bends in shear up to the Coulomb limit, then slips.
fn patch(
    p: &mut Patch,
    bed: &Bed,
    r: &Recipe,
    load: f64,
    mass: f64,
    k: f64,
    travel: f64,
    velocity: f64,
    seed: u64,
) -> (f64, f64, f64) {
    let pitch = r.setting("tread_mm") * 0.001;
    let grain = r.setting("grain_mm") * 0.001;
    let rough =
        r.setting("roughness_um") * 1e-6 + r.setting("gravel") * r.setting("stone_mm") * 0.000025;
    let mu = r.setting("friction");
    let tread = (TAU * travel / pitch).sin();
    // Many asperities share the load, so only their averaged relief
    // changes the overall patch indentation.
    let h = rough * (0.12 * relief(travel / grain, seed) + 0.055 * tread);
    let depth = (p.z - bed.x + h).max(0.);
    let d = (depth - p.compression) / DT;
    p.compression = depth;
    p.peak_depth = p.peak_depth.max(depth);
    let thickness = r.setting("sole_mm") * 0.001;
    let engaged = smooth(depth / (0.045 * thickness));
    let c = 2. * r.setting("loss_ratio") * (mass * k).sqrt();
    // Gradually stiffen as the foam approaches bottoming out.
    let elastic = k * depth * (1. + 2. * (depth / thickness).min(2.).powi(2));
    let normal = (elastic + c * engaged * d).max(0.);
    p.v += DT * (load - normal) / mass;
    p.z += DT * p.v;
    p.impulse += normal * DT;
    // Dampen free rebound into the leg after loss of contact.
    if depth == 0. && p.v < 0. {
        p.v *= (-DT * 590.).exp();
    }
    // Fine tread deformation modulates the local sliding limit. The two
    // length scales represent the aggregate and the fine surface texture.
    let texture = 0.65 * relief(travel / grain, seed)
        + 0.35 * relief(travel / (grain * 0.24), seed.wrapping_add(7));
    let bound = mu * normal * (1. - (rough / grain).min(0.5) * (0.5 + 0.5 * texture));
    let shear_k = 0.32 * k;
    let trial = p.shear + velocity * DT;
    p.shear = trial.clamp(-bound / shear_k, bound / shear_k);
    let shear = shear_k * p.shear;
    p.work += shear.abs() * (trial - p.shear).abs();
    (normal, shear, d * engaged)
}

fn projection(shape: &[f64], node: usize, dir: [f64; 3]) -> f64 {
    (0..3).map(|i| shape[3 * node + i] * dir[i]).sum()
}

// A population of dislodged grains. Each particle gets a size, speed,
// short ballistic flight and a rounded impulse whose integral is m Δv.
// This models collisions with the floor, not a granular packing solver.
fn stones(r: &Recipe, seed: &mut u64, contacts: &[[f64; 4]], out: &mut [f64]) -> usize {
    let coverage = r.setting("gravel");
    if coverage == 0. {
        return 0;
    }
    let diameter = r.setting("stone_mm") * 0.001;
    // Approximately 140 cm² of tread area. Effective grain contact modulus 5 GPa.
    let count = (coverage * 0.014 / diameter.powi(2)).round() as usize;
    let mut n = 0;
    for _ in 0..count {
        // Grains come free in clusters as the tread seats and pushes
        // away. The middle of the stance mostly holds them in place.
        let u = uniform(seed);
        let phase = if uniform(seed) < 0.74 {
            0.38 * u * u
        } else {
            1. - 0.35 * u
        };
        let i = (phase * (contacts.len() - 1) as f64) as usize;
        let [a, b, _, _] = contacts[i];
        let weight = a + b;
        if weight <= 1. {
            continue;
        }
        let d = diameter * (0.55 + 0.9 * uniform(seed));
        let mass = 2600. * PI / 6. * d.powi(3);
        let speed = (weight / (r.setting("body_kg") * 9.81)).sqrt()
            * r.speed
            * (0.05 + uniform(seed) * 0.36);
        let start = i + (2. * speed / 9.81 * RATE).round() as usize;
        let duration =
            (RATE * 2.94 * (mass * mass / (0.5 * d * 2.5e19 * speed.max(0.001))).powf(0.2))
                .round()
                .clamp(5., 80.) as usize;
        if start + duration > out.len() {
            continue;
        }
        let scale = mass * speed * 1.32 * RATE * (PI / (2. * duration as f64)).sin();
        for j in 0..duration {
            out[start + j] += scale * (PI * (j as f64 + 0.5) / duration as f64).sin()
        }
        n += 1;
    }
    n
}

pub(super) fn render_step(
    at: Contact,
    r: &Recipe,
    seconds: f64,
    times: &mut Vec<f64>,
) -> (Hit, Value) {
    let body = at.body;
    let (toe, heading) = doublet::forefoot(&at, r);
    let kg = r.setting("body_kg");
    let period = 60. / r.setting("cadence");
    let stance = r.setting("stance") * period;
    let run = smooth((1.14 - r.setting("stance")) / 0.46);
    let mut seed = r.setting("seed") as u64;
    // Consecutive seeds alternate feet. Mix adjacent integers before
    // drawing approach speed, shoe angle, contact area and floor position.
    let side = if seed % 2 == 0 { 1. } else { -1. };
    for _ in 0..5 {
        uniform(&mut seed);
    }
    let placement = 2. * uniform(&mut seed) - 1.;
    let angle = 2. * uniform(&mut seed) - 1.;
    let strike = r.speed * (0.87 + 0.26 * uniform(&mut seed) + 0.046 * side);
    let touchdown = r.setting("roll") * stance * (1. + 0.22 * angle + 0.06 * side);
    let delay = (touchdown * RATE).round() as usize;
    times.push(delay as f64 / RATE);
    let samples = (stance * RATE).round() as usize;
    let length = samples + (seconds.clamp(0.45, 2.) * RATE) as usize;
    let area = 0.062;
    let air_gap = r.setting("cavity_mm") * 0.001;
    let air_spring = if air_gap > 0. {
        AIR.density * AIR.speed.powi(2) * area / air_gap.max(0.005)
    } else {
        0.
    };
    let stiffness = r.setting("support_mn_m") * 1e6 + air_spring;
    // Different landing positions along a supported floor engage a
    // different fraction of its moving mass.
    let mass = r.setting("support_kg") * (1. + 0.24 * placement) + body.mass;
    let loss = r.setting("support_loss");
    let mut bed = Bed {
        x: 0.,
        v: 0.,
        mass,
        stiffness,
        damper: 2. * loss * (stiffness * mass).sqrt(),
    };
    let support_hz = (stiffness / mass).sqrt() / TAU;
    let mut pads = [Patch::default(), Patch::default()];
    let masses = [0.019 * kg, 0.014 * kg];
    let speeds = [strike, strike * (0.59 + 0.19 * run) * (1. - 0.32 * angle)];
    let patch_area = [1. - 0.28 * angle, 1.32 + 0.23 * angle];
    let normalizer = (0..samples)
        .map(|i| load(i as f64 / samples as f64, run))
        .sum::<f64>()
        * DT;
    let impulse = kg * 9.81 * period - masses[0] * speeds[0] - masses[1] * speeds[1];
    let motion = r.setting("scuff_mm") * 0.001 * (0.52 + 0.96 * uniform(&mut seed));
    // A loose layer yields in series with the sole. Its effective
    // compliance scales with grain size and fractional coverage.
    let sole_k = r.setting("sole_mpa") * 1e6 * 0.0035 / (r.setting("sole_mm") * 0.001);
    let k = 1. / (1. / sole_k + r.setting("gravel") * r.setting("stone_mm") * 0.001 / 3500.);
    let mut force = vec![0.; length];
    let mut drive = vec![[0.; 4]; samples];
    let mut audio = vec![0.; length];
    let distance = (0..3)
        .map(|i| (at.listener[i] - body.centre[i]).powi(2))
        .sum::<f64>()
        .sqrt()
        .max(0.05);
    let mut travel = [0.; 2];
    let mut lugs = [
        tread::Tread::new(r, distance, seed),
        tread::Tread::new(r, distance, seed ^ 0x719fc63),
    ];
    let scuff = [
        0.65 + 0.65 * uniform(&mut seed),
        0.54 + 0.92 * uniform(&mut seed),
    ];
    let push_duration = 0.63 + 0.72 * uniform(&mut seed);
    // Linearized vertical leg response around the prescribed gait.
    // Body motion is the perturbation to that trajectory. The floor and
    // the loaded patches feed back through the spring and damper.
    let leg_k = r.setting("leg_kn_m") * 1000.;
    let leg_c = 2. * 0.32 * (kg * leg_k).sqrt();
    let mut body_shift = 0.;
    let mut body_v = 0.;
    let mut max_shift: f64 = 0.;
    let mut peak: f64 = 0.;
    let mut bed_peak: f64 = 0.;
    let mut source = 0.;
    let mut last_air = 0.;
    let mut last_shear = 0.;
    let mut shear_sound = 0.;
    let direction =
        std::array::from_fn::<_, 3, _>(|k| (at.listener[k] - body.centre[k]) / distance);
    let cosine = (0..3).map(|k| direction[k] * heading[k]).sum::<f64>();
    let shear_gain = AIR.density * 0.052f64.powi(3) * cosine
        / (2. * AIR.speed * distance * (masses[0] + masses[1]));
    for i in 0..length {
        if i < samples {
            let u = i as f64 / samples as f64;
            let reference = load(u, run) * impulse / normalizer;
            let transfer = smooth((u - touchdown / stance) / (0.76 - touchdown / stance));
            let ankle = pads[0].z * (1. - transfer) + pads[1].z * transfer;
            let ankle_v = pads[0].v * (1. - transfer) + pads[1].v * transfer;
            let correction = leg_k * (body_shift - ankle) + leg_c * (body_v - ankle_v);
            // Limit the passive response as the leg unloads at toe-off.
            let total = reference + correction.clamp(-0.35 * reference, 0.35 * reference);
            body_v += DT * (reference - total) / kg;
            body_shift += DT * body_v;
            max_shift = max_shift.max(body_shift.abs());
            let mut flow = 0.;
            for j in 0..2 {
                let begin = if j == 0 { 0 } else { delay };
                if i < begin {
                    continue;
                }
                if i == begin {
                    pads[j].z = bed.x - r.setting("roughness_um") * 0.0000002;
                    pads[j].v = bed.v + speeds[j]
                }
                let share = if j == 0 { 1. - transfer } else { transfer };
                let duration = stance * (0.12 - 0.04 * run);
                let t = (i - begin) as f64 * DT;
                let push = (stance - i as f64 * DT) / (duration * push_duration);
                let velocity = scuff[j] * motion / duration
                    * ((if j == 0 { 0.68 } else { 0.22 }) * (-t / duration).exp()
                        - if j == 1 {
                            0.88 * push * (-push).exp() / push_duration
                        } else {
                            0.
                        });
                travel[j] += velocity * DT;
                let work = pads[j].work;
                let (f, tangential, d) = patch(
                    &mut pads[j],
                    &bed,
                    r,
                    total * share,
                    masses[j],
                    k * patch_area[j],
                    travel[j],
                    velocity,
                    seed.wrapping_add(j as u64),
                );
                lugs[j].advance(&mut audio[i..], f, d, pads[j].work - work, velocity * DT);
                drive[i][j] = f;
                drive[i][2 + j] = tangential;
                force[i] += f;
                flow += d * 0.00045;
            }
            // Air squeezed from beneath the tread is a compact volume source.
            let air = AIR.density * (flow - last_air) * RATE / (4. * PI * distance);
            last_air = flow;
            source += 0.24 * (air - source);
            let shear = drive[i][2] + drive[i][3];
            shear_sound += 0.15 * (shear_gain * RATE * (shear - last_shear) - shear_sound);
            last_shear = shear;
            audio[i] += source + shear_sound;
            peak = peak.max(force[i]);
        }
        let acc = bed.advance(force[i]);
        bed_peak = bed_peak.max(bed.x.abs());
        // Only a fraction of the area moves in phase. A loaded sole
        // damps the support, especially at the onset of weight transfer.
        let coherence = (0.30 + 0.07 * placement) / (1. + force[i] / (kg * 9.81));
        audio[i] += coherence * AIR.density * area * acc / (TAU * distance);
    }
    let mut grains = vec![0.; length];
    let particles = stones(r, &mut seed, &drive, &mut grains);
    // Direct acceleration radiation from stone rebounds. The sphere
    // radius cubed / mass factor cancels for grains of common density.
    let normal_cos = (0..3)
        .map(|k| direction[k] * body.normals[at.node][k])
        .sum::<f64>();
    let grain_gain = 3. * AIR.density * normal_cos.abs() / (8. * PI * 2600. * distance * AIR.speed);
    let mut last = 0.;
    let mut pressure = 0.;
    for (p, f) in audio.iter_mut().zip(&grains) {
        pressure += 0.28 * (grain_gain * RATE * (f - last) - pressure);
        *p += pressure;
        last = *f;
    }
    let (re, im) = body.radiation(at.listener, &AIR);
    // Trapezoidal integration of mass-normalized panel modes. The support
    // adds a distributed loss term, including on a hard-backed slab.
    for (j, m) in body.modes.iter().enumerate() {
        let w = TAU * m.hz;
        let damp = w * (m.loss + 0.12 * loss) + 2. * m.radiation_decay;
        let mut phi = [0.; 4];
        for (k, node) in [at.node, toe].into_iter().enumerate() {
            phi[k] = -projection(&m.shape, node, body.normals[node]);
            phi[k + 2] = projection(&m.shape, node, heading);
        }
        let mut x = 0.;
        let mut v = 0.;
        let mut a = 0.;
        let inv = 1. / (1. + 0.5 * DT * damp + 0.25 * DT * DT * w * w);
        for i in 0..length {
            let f = drive.get(i).map_or(0., |s| {
                s[0] * phi[0] + s[1] * phi[1] + s[2] * phi[2] + s[3] * phi[3]
            }) + grains[i] * phi[1];
            let half = v + 0.5 * DT * a;
            let pred = x + 0.5 * DT * (v + half);
            a = (f - w * w * pred - damp * half) * inv;
            v = half + 0.5 * DT * a;
            x = pred + 0.25 * DT * DT * a;
            audio[i] += re[j] * a - im[j] * w * v;
        }
    }
    let info = json!({"tread_contacts":lugs[0].events()+lugs[1].events(),"landing_speed_m_s":strike,"stance_s":stance,"interval_s":period,"support_hz":support_hz,"body_shift_mm":max_shift*1000.,
        "floor_travel_mm":bed_peak*1000.,"peak_load_n":peak,"impulse_ns":pads[0].impulse+pads[1].impulse,
        "compression_mm":pads.iter().map(|p|p.peak_depth*1000.).collect::<Vec<_>>(),
        "shear_work_j":pads[0].work+pads[1].work,"stone_impacts":particles,"seed":r.setting("seed")});
    (
        Hit {
            audio,
            force,
            contact_ms: stance * 1000.,
            peak_force: peak,
        },
        info,
    )
}
