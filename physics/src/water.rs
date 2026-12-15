//! Experimental sound from entrained air. Independent small-amplitude
//! spherical oscillators drive a baffled air piston at the free surface.
//! See docs/studio.md for assumptions and references.
use crate::{
    render::{AIR, FULL_SCALE_PA, RATE, wav24_channels},
    room::Room,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::f64::consts::PI;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Drip,
    Splash,
    Pour,
    Flow,
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Water {
    pub kind: Kind,
    pub radius_mm: f64,
    pub spread: f64,
    pub height_m: f64,
    /// Water volume per event for splash or drip, per second for pour or flow.
    pub volume_ml: f64,
    pub air_percent: f64,
    pub seconds: f64,
    pub seed: u32,
    pub room: Option<Room>,
}
pub fn presets() -> Vec<Water> {
    use Kind::*;
    [
        (Drip, 0.85, 0., 0.22, 0.05, 5., 0.4),
        (Splash, 1.8, 0.88, 0.8, 450., 4., 1.2),
        (Pour, 1.1, 0.64, 0.24, 160., 3., 3.),
        (Flow, 1.65, 0.94, 0.55, 950., 6., 4.),
    ]
    .map(
        |(kind, radius_mm, spread, height_m, volume_ml, air_percent, seconds)| Water {
            kind,
            radius_mm,
            spread,
            height_m,
            volume_ml,
            air_percent,
            seconds,
            seed: 42,
            room: None,
        },
    )
    .to_vec()
}
struct Noise(u64);
impl Noise {
    fn unit(&mut self) -> f64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((self.0 >> 32) as f64 + 0.5) / 4294967296.
    }
}
const RHO: f64 = 998.;
const GRAVITY: f64 = 9.81;
fn omega(r: f64) -> f64 {
    let gamma = 1.4;
    ((3. * gamma * 101325. + (3. * gamma - 1.) * 2. * 0.072 / r) / RHO).sqrt() / r
}
fn sphere_ml(r: f64) -> f64 {
    4. * PI * r.powi(3) * 1e6 / 3.
}

/// Integrate the decaying sinusoid with an exact two-point recurrence.
/// x(0)=0, x'(0)=v, upper bounded by available incident energy.
fn bubble(audio: &mut [f64], at: usize, r: f64, v: f64, periodic: bool) {
    let w = omega(r);
    // Viscous and acoustic loss plus an effective thermal decay.
    let beta = 2. * 0.001 / (RHO * r * r) + w * w * r / (2. * 1480.) + 0.012 * w;
    let wd = (w * w - beta * beta).sqrt();
    let decay = (-beta / RATE).exp();
    let a = 2. * decay * (wd / RATE).cos();
    let b = decay * decay;
    // Air pressure at one metre = rho_air * V'' / (2 pi).
    let gain = 2. * AIR.density * r * r * v;
    let mut prev = -2. * beta * gain;
    let mut curr = decay
        * (prev * (wd / RATE).cos() + gain * (beta * beta - wd * wd) / wd * (wd / RATE).sin());
    let n = audio.len();
    let end = if periodic { n } else { n - at };
    for i in 0..end.min((14. * RATE / beta).ceil() as usize) {
        audio[(i + at) % n] += prev;
        (prev, curr) = (curr, a * curr - b * prev);
    }
}

impl Water {
    pub fn render(&self) -> Result<(Vec<u8>, Value), String> {
        let (audio, info) = self.pressure()?;
        Ok((
            wav24_channels(&audio, self.room.as_ref().map_or(1, Room::channels)),
            info,
        ))
    }
    pub fn validate(&self) -> Result<(), String> {
        if let Some(room) = &self.room {
            room.validate()?;
        }
        for (name, v, min, max) in [
            ("radius (mm)", self.radius_mm, 0.25, 5.),
            ("log radius spread", self.spread, 0., 1.),
            ("fall (m)", self.height_m, 0.01, 12.),
            ("water (ml)", self.volume_ml, 0.001, 10000.),
            ("air (%)", self.air_percent, 0.01, 20.),
            ("duration (s)", self.seconds, 0.25, 12.),
        ] {
            if !(min..=max).contains(&v) {
                return Err(format!("{name} must be {min}–{max}"));
            }
        }
        Ok(())
    }
    pub(crate) fn pressure(&self) -> Result<(Vec<f64>, Value), String> {
        use Kind::*;
        self.validate()?;
        let periodic = self.kind == Flow;
        let n = (self.seconds * RATE).round() as usize;
        let r0 = self.radius_mm / 1000.;
        let span = 3. * self.spread;
        let mean = sphere_ml(r0) * if span == 0. { 1. } else { span.sinh() / span };
        let volume = self.volume_ml
            * if matches!(self.kind, Pour | Flow) {
                self.seconds
            } else {
                1.
            };
        let count = if self.kind == Drip {
            1
        } else {
            (volume * self.air_percent / 100. / mean).round() as usize
        };
        if count == 0 || count > 40000 {
            return Err(format!(
                "Estimated {count} bubbles. Adjust volume, air fraction or radius to yield 1–40000."
            ));
        }
        let mut rng = Noise(self.seed as u64);
        let mut audio = vec![0.; n];
        let mut events = Vec::new();
        let mut audible = 0;
        let mut entrained = 0.;
        let mut steps = 0usize;
        for i in 0..count {
            let r = r0 * ((2. * rng.unit() - 1.) * self.spread).exp();
            entrained += sphere_ml(r);
            let u = rng.unit();
            let time = match self.kind {
                Drip => 0.05,
                Splash => 0.02 + 0.75 * u.powi(3),
                Pour => 0.025 + 0.90 * (0.5 - ((1. - 2. * u).asin() / PI)),
                Flow => u,
            };
            let hz = omega(r) / (2. * PI);
            if hz > 18000. {
                continue;
            }
            // Limit work for recipes with many large, long-lived oscillators.
            steps += (14. * RATE / (0.012 * omega(r))) as usize;
            if steps > 150_000_000 {
                return Err("Reduce duration or water volume for this bubble size".into());
            }
            let at = (time * n as f64) as usize;
            // A small fraction of entry speed excites the radial motion. Limit
            // displacement to the linear regime and total kinetic energy per event.
            let entry = (2. * GRAVITY * self.height_m).sqrt();
            let mass = 4. * PI * RHO * r.powi(3);
            let v = (entry * (0.018 + 0.062 * rng.unit()))
                .min(0.01 * omega(r) * r)
                .min(entry * (volume * 1e-6 * RHO / (mass * count as f64)).sqrt());
            bubble(&mut audio, at, r, v, periodic);
            audible += 1;
            if i % count.div_ceil(300) == 0 {
                events.push([at as f64 / RATE, hz, r * 1000.]);
            }
        }
        if audible == 0 {
            return Err("No bubbles below 18 kHz. Increase radius.".into());
        }
        let mut distance = 1.;
        if let Some(room) = &self.room {
            audio = room.record(&audio, periodic)?;
            distance = room.direct_distance();
        }
        let channels = self.room.as_ref().map_or(1, Room::channels);
        let peak = audio.iter().map(|p| p.abs()).fold(0., f64::max);
        let seconds = audio.len() as f64 / channels as f64 / RATE;
        Ok((
            audio,
            json!({"channels":channels,"events":events,"bubbles":count,"audible":audible,"entrained_ml":entrained,"loop":periodic,"distance":distance,"peak_pa":peak,"clipped":peak>FULL_SCALE_PA,"seconds":seconds}),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn minnaert() {
        let f = omega(0.001) / (2. * PI);
        assert!((f - 3287.).abs() < 5.);
        let mut a = vec![0.; 4800];
        bubble(&mut a, 0, 0.001, 0.1, false);
        let cycles = a.windows(2).filter(|p| p[0] < 0. && p[1] >= 0.).count();
        assert!(
            (cycles as f64
                - f * 14. / (0.012 * omega(0.001) + omega(0.001).powi(2) * 0.001 / 2960. + 2.))
                .abs()
                < 2.
        );
    }
    #[test]
    fn wraps() {
        let mut x = vec![0.; 24000];
        let mut y = x.clone();
        bubble(&mut x, 23998, 0.003, 0.1, true);
        bubble(&mut y, 0, 0.003, 0.1, false);
        x.rotate_left(23998);
        assert_eq!(x, y);
    }
    #[test]
    fn library() {
        for mut r in presets() {
            let (a, m) = r.render().unwrap();
            assert_eq!(a, r.render().unwrap().0);
            assert!(m["peak_pa"].as_f64().unwrap() > 0.0001);
            assert_eq!(m["clipped"], false);
            r.seed += 1;
            assert_ne!(a, r.render().unwrap().0);
        }
    }
    #[test]
    fn budgets() {
        let mut r = presets().pop().unwrap();
        r.radius_mm = 0.25;
        r.volume_ml = 10000.;
        assert!(r.render().is_err());
        r.seconds = f64::NAN;
        assert!(r.render().is_err());
    }
}
