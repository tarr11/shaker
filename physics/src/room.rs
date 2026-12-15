//! Image-source response of a rectangular enclosure. Coordinates
//! in metres, Z up. The direct path has gain 1/d for dry audio measured at 1 m.
//! Specular, frequency-independent absorption, no diffusion or occlusion.
use crate::render::{AIR, RATE};
use rustfft::{FftPlanner, num_complex::Complex};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Room {
    pub size: [f64; 3],
    pub source: [f64; 3],
    pub listener: [f64; 3],
    /// Fraction of incident energy lost at each of the six faces.
    /// X min, X max, Y min, Y max, floor, ceiling.
    pub absorption: [f64; 6],
    /// Spaced omnidirectional microphones, centred on the listener.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stereo: Option<Stereo>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Stereo {
    pub spacing_cm: f64,
    /// Clockwise bearing from +Y, in degrees. At zero, right is +X.
    pub facing_deg: f64,
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    (0..3).map(|k| (a[k] - b[k]).powi(2)).sum::<f64>().sqrt()
}

impl Room {
    pub fn validate(&self) -> Result<(), String> {
        for (k, &side) in self.size.iter().enumerate() {
            if !(1.0..=100.).contains(&side) {
                return Err("Room dimensions must be 1–100 m".into());
            }
            for point in [self.source, self.listener] {
                if !(0.05..=side - 0.05).contains(&point[k]) {
                    return Err("Keep the source and listener at least 5 cm inside the room".into());
                }
            }
        }
        if !self.absorption.iter().all(|a| (0.0..=1.).contains(a)) {
            return Err("Absorption must be between zero and one".into());
        }
        if self.direct_distance() < 0.25 {
            return Err("Keep listener at least 25 cm from source".into());
        }
        if let Some(pair) = self.stereo {
            if !(1.0..=100.).contains(&pair.spacing_cm) || !(0.0..=360.).contains(&pair.facing_deg)
            {
                return Err("Use spacing of 1–100 cm and facing of 0–360 degrees.".into());
            }
            for mic in self.microphones(pair) {
                mic.validate().map_err(|e| format!("Stereo pair. {e}"))?;
            }
        }
        Ok(())
    }

    fn microphones(&self, pair: Stereo) -> [Room; 2] {
        let bearing = pair.facing_deg.to_radians();
        [-1., 1.].map(|side| {
            let offset = pair.spacing_cm * side / 200.;
            let mut mic = self.clone();
            mic.stereo = None;
            mic.listener[0] += offset * bearing.cos();
            mic.listener[1] -= offset * bearing.sin();
            mic
        })
    }
    pub fn channels(&self) -> u16 {
        if self.stereo.is_some() { 2 } else { 1 }
    }
    /// Interleaved pressure. Wrap each channel independently for loops,
    /// before padding, so a late reflection never crosses between microphones.
    pub fn record(&self, source: &[f64], periodic: bool) -> Result<Vec<f64>, String> {
        self.map_responses(|ir| {
            let mut wet = convolve(source, &ir);
            if periodic && !source.is_empty() {
                let n = source.len();
                for i in n..wet.len() {
                    wet[i % n] += wet[i];
                }
                wet.truncate(n);
            }
            wet
        })
    }
    fn map_responses(&self, process: impl Fn(Vec<f64>) -> Vec<f64>) -> Result<Vec<f64>, String> {
        self.validate()?;
        if let Some(pair) = self.stereo {
            let [left, right] = self.microphones(pair);
            let mut a = process(left.impulse()?);
            let mut b = process(right.impulse()?);
            let frames = a.len().max(b.len());
            a.resize(frames, 0.);
            b.resize(frames, 0.);
            Ok(a.into_iter().zip(b).flat_map(|(l, r)| [l, r]).collect())
        } else {
            Ok(process(self.impulse()?))
        }
    }
    pub fn response_wav(&self) -> Result<Vec<u8>, String> {
        Ok(float_channels(
            &self.map_responses(|ir| ir)?,
            self.channels(),
        ))
    }
    pub fn direct_distance(&self) -> f64 {
        distance(self.source, self.listener)
    }

    /// Reflect the source across a lattice of rooms. A signed tile number
    /// tells us which wall is struck first and how many alternating impacts
    /// occur along that axis. Pressure reflection is sqrt(1 - absorption).
    pub fn impulse(&self) -> Result<Vec<f64>, String> {
        self.validate()?;
        const MAX_ORDER: i32 = 64;
        const DURATION: f64 = 2.;
        let mut ir = vec![0.; (DURATION * RATE) as usize + 2];
        let axes: [Vec<_>; 3] = std::array::from_fn(|k| {
            (-MAX_ORDER..=MAX_ORDER)
                .map(|i| {
                    let n = i.abs();
                    let first = 2 * k + usize::from(i > 0);
                    let other = first ^ 1;
                    let gain = (1. - self.absorption[first]).sqrt().powi((n + 1) / 2)
                        * (1. - self.absorption[other]).sqrt().powi(n / 2);
                    let pos = i as f64 * self.size[k]
                        + if n % 2 == 0 {
                            self.source[k]
                        } else {
                            self.size[k] - self.source[k]
                        };
                    (n, (pos - self.listener[k]).powi(2), gain)
                })
                .collect()
        });
        let mut end = 0;
        for &(ix, x, gx) in &axes[0] {
            if gx == 0. {
                continue;
            }
            for &(iy, y, gy) in &axes[1] {
                if gy == 0. || ix + iy > MAX_ORDER {
                    continue;
                }
                let skip = (ix + iy) as usize;
                for &(_, z, gz) in &axes[2][skip..axes[2].len() - skip] {
                    let d = (x + y + z).sqrt();
                    let t = d / AIR.speed;
                    if t >= DURATION {
                        continue;
                    }
                    let gain = gx * gy * gz / d;
                    if gain < 1e-9 {
                        continue;
                    }
                    let sample = t * RATE;
                    let j = sample.floor() as usize;
                    ir[j] += gain * (1. - sample.fract());
                    ir[j + 1] += gain * sample.fract();
                    end = end.max(j + 2);
                }
            }
        }
        ir.truncate(end);
        Ok(ir)
    }
}

/// Zero padding makes this a linear convolution, preserving the full decay.
pub fn convolve(signal: &[f64], ir: &[f64]) -> Vec<f64> {
    if signal.is_empty() || ir.is_empty() {
        return Vec::new();
    }
    let len = signal.len() + ir.len() - 1;
    let n = len.next_power_of_two();
    let mut plan = FftPlanner::<f64>::new();
    let fft = plan.plan_fft_forward(n);
    let spectrum = |s: &[f64]| {
        let mut buf = vec![Complex::default(); n];
        for (c, &x) in buf.iter_mut().zip(s) {
            c.re = x
        }
        fft.process(&mut buf);
        buf
    };
    let mut buf = spectrum(signal);
    for (a, b) in buf.iter_mut().zip(spectrum(ir)) {
        *a *= b
    }
    plan.plan_fft_inverse(n).process(&mut buf);
    buf.into_iter().take(len).map(|v| v.re / n as f64).collect()
}

/// A dimensionless transfer function can exceed unity. Preserve it exactly
/// to float precision instead of normalising or clipping to integer PCM.
pub fn float_wav(samples: &[f64]) -> Vec<u8> {
    float_channels(samples, 1)
}
fn float_channels(samples: &[f64], channels: u16) -> Vec<u8> {
    let n = samples.len() as u32;
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(48 + 4 * n).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&3u16.to_le_bytes());
    bytes.extend_from_slice(&channels.to_le_bytes());
    bytes.extend_from_slice(&(RATE as u32).to_le_bytes());
    bytes.extend_from_slice(&(RATE as u32 * 4).to_le_bytes());
    bytes.extend_from_slice(&(4 * channels).to_le_bytes());
    bytes.extend_from_slice(&32u16.to_le_bytes());
    bytes.extend_from_slice(b"fact");
    bytes.extend_from_slice(&4u32.to_le_bytes());
    bytes.extend_from_slice(&(n / channels as u32).to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&(4 * n).to_le_bytes());
    for &sample in samples {
        bytes.extend_from_slice(&(sample as f32).to_le_bytes());
    }
    bytes
}

#[derive(Serialize)]
pub struct Arrival {
    pub surface: &'static str,
    pub distance_m: f64,
    pub delay_ms: f64,
    pub relative_db: f64,
}

impl Room {
    /// Straight path and the six single-bounce images. A perfectly absorbing
    /// surface has no reflected arrival. Levels are relative to the direct sound.
    pub fn arrivals(&self) -> Result<Vec<Arrival>, String> {
        self.validate()?;
        let direct = self.direct_distance();
        let mut paths = vec![Arrival {
            surface: "Direct",
            distance_m: direct,
            delay_ms: direct / AIR.speed * 1000.,
            relative_db: 0.,
        }];
        for (i, surface) in ["Left", "Right", "Front", "Back", "Floor", "Ceiling"]
            .into_iter()
            .enumerate()
        {
            if self.absorption[i] >= 1. {
                continue;
            }
            let mut p = self.source;
            let j = i / 2;
            p[j] = if i % 2 == 0 {
                -p[j]
            } else {
                2. * self.size[j] - p[j]
            };
            let d = distance(p, self.listener);
            paths.push(Arrival {
                surface,
                distance_m: d,
                delay_ms: d / AIR.speed * 1000.,
                relative_db: 20. * ((1. - self.absorption[i]).sqrt() * direct / d).log10(),
            });
        }
        paths.sort_by(|a, b| a.distance_m.total_cmp(&b.distance_m));
        Ok(paths)
    }
}
