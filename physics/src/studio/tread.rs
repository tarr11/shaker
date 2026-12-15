//! Statistical radiation from small, spatially distributed tread contacts.
//! The two gross shoe patches drive the floor. Local lugs do not all seat
//! at once. Partition dissipated work among short, independently damped
//! contacts, without changing the net normal load on the panel.
use super::{Recipe, gait::uniform};
use crate::render::{AIR, RATE};
use std::f64::consts::TAU;

pub(super) struct Tread {
    seed: u64,
    pitch: f64,
    grain: f64,
    rough: f64,
    stiffness: f64,
    coupling: f64,
    distance: f64,
    spacing: f64,
    loose: f64,
    spread: f64,
    events: usize,
    closing: f64,
    sliding: f64,
}

impl Tread {
    pub fn new(r: &Recipe, distance: f64, mut seed: u64) -> Self {
        let pitch = r.setting("tread_mm") * 0.001;
        let rough = (r.setting("roughness_um") / 65.).sqrt().min(2.);
        let stiffness = (r.setting("sole_mpa") / 1.4 * 18. / r.setting("sole_mm")).sqrt();
        // The tread seats across the footprint as the heel rolls.
        let spread = (0.03 + 0.032 * uniform(&mut seed)) / stiffness.powf(0.35);
        Self {
            spread,
            seed,
            pitch,
            rough,
            grain: r.setting("grain_mm") * 0.001,
            stiffness,
            coupling: AIR.density * AIR.speed / (TAU * distance * distance),
            distance: 0.,
            spacing: 0.,
            loose: r.setting("gravel"),
            events: 0,
            closing: 0.,
            sliding: 0.,
        }
    }
    // Integrate mechanical work over a patch of texture. Stick contributes
    // no sliding energy. A row of lugs sweeps through the contact as the
    // foam compresses or lifts, even at zero horizontal slip.
    pub fn advance(&mut self, out: &mut [f64], normal: f64, speed: f64, slip_j: f64, travel: f64) {
        if normal <= 0. {
            return;
        }
        // Slow weight transfer mainly stores strain energy. Radiation
        // efficiency rises with the square of the local closing speed.
        self.closing += normal * speed.abs() / RATE * (speed / 0.25).powi(2).min(1.);
        // A slowly creeping sole radiates less than a fast scuff.
        self.sliding += slip_j * (travel.abs() * RATE / 0.12).min(1.).powi(2);
        self.distance += travel.abs() + speed.abs() * self.pitch / 0.0025 / RATE;
        if self.distance < self.spacing {
            return;
        }
        self.distance -= self.spacing;
        self.spacing = self.grain * (0.12 + uniform(&mut self.seed) * 0.32);
        let close = std::mem::take(&mut self.closing);
        let slip = std::mem::take(&mut self.sliding);
        // Effective acoustic efficiencies. These are estimates, not fitted
        // shoe measurements. Energy is divided among the contacts below.
        let energy = self.coupling
            * (close * 1.4e-6 * (0.3 + self.rough)
                + slip * (1.1e-8 + self.loose * 4.5e-8) * self.rough);
        if energy < 1e-14 {
            return;
        }
        let count = (0.075 / self.pitch).round().clamp(5., 16.) as usize;
        for _ in 0..count {
            // Distribution of contact times across the rolling tread.
            let u = uniform(&mut self.seed);
            let lag = self.spread * u * (0.55 + 0.45 * u);
            let delay = (lag * RATE) as usize;
            let radius = 0.5 * self.pitch * (0.5 + uniform(&mut self.seed));
            let hard = self.stiffness.clamp(0.65, 2.5) * (1. + self.loose * 0.4);
            // Short, broadband damped contacts rather than pitched tones.
            let f = (hard * 0.003 / radius * 140. * (9f64).powf(uniform(&mut self.seed)))
                .clamp(115., 6800.);
            let decay = f * (0.75 + 1.5 * uniform(&mut self.seed));
            let steps = (6. * RATE / decay) as usize;
            if delay + steps >= out.len() {
                continue;
            }
            let omega = TAU * f;
            // Integral of exp(-2at) sin²(wt) is w²/(4a(a²+w²)).
            let gain = (energy / count as f64 * 4. * decay * (1. + (decay / omega).powi(2))).sqrt();
            let sign = if uniform(&mut self.seed) < 0.5 {
                -1.
            } else {
                1.
            };
            let pole = (-decay / RATE).exp();
            let coeff = 2. * pole * (omega / RATE).cos();
            let mut prev = 0.;
            let mut value = gain * sign * pole * (omega / RATE).sin();
            for dest in &mut out[delay..delay + steps] {
                *dest += value;
                (prev, value) = (value, coeff * value - pole * pole * prev);
            }
            self.events += 1;
        }
    }

    pub fn events(&self) -> usize {
        self.events
    }
}
