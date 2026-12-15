//! Steady sliding contact at one point of the resonant body. A textured
//! counterface passes the point at constant speed. Generate a periodic spatial
//! profile, convert indentation to force, and solve the damped modal equations
//! in the frequency domain, so there is no onset or discontinuity at the seam.
use crate::render::{Air, Contact, RATE};
use rustfft::{FftPlanner, num_complex::Complex};
use std::f64::consts::TAU;

pub struct Sliding {
    /// m/s across the local tangent
    pub speed: f64,
    /// Normal load in newtons
    pub load: f64,
    /// Spatial correlation length in metres
    pub grain: f64,
    /// RMS height of the rough path in metres
    pub roughness: f64,
    pub friction: f64,
    pub seed: u64,
}

impl Sliding {
    /// A periodic, linearly interpolated height profile. Varying speed changes
    /// how many asperities pass the contact in one second.
    fn height(&self, samples: usize) -> Vec<f64> {
        let knots = (samples as f64 / RATE * self.speed / self.grain)
            .round()
            .clamp(2., samples as f64 / 4.) as usize;
        let mut state = self.seed;
        let heights: Vec<_> = (0..knots)
            .map(|_| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                ((state >> 11) as f64 / 4503599627370496. - 1.) * self.roughness * (4.5f64).sqrt()
            })
            .collect();
        (0..samples)
            .map(|i| {
                let x = i as f64 * knots as f64 / samples as f64;
                let j = x.floor() as usize;
                let f = x.fract();
                heights[j] * (1. - f) + heights[(j + 1) % knots] * f
            })
            .collect()
    }

    /// Quasi-static Hertz contact against a rounded steel asperity. Find
    /// the mean displacement giving the requested average normal force,
    /// including loss of contact at low points of the profile.
    pub fn force(&self, at: Contact, samples: usize) -> Vec<f64> {
        let m = at.body.material;
        let k = 4. / 3. * 0.001f64.sqrt()
            / ((1. - m.poisson.powi(2)) / m.contact_young + (1. - 0.29f64.powi(2)) / 200e9);
        let height = self.height(samples);
        let force = |d: f64| {
            let d = d.max(0.);
            k * d * d.sqrt()
        };
        let range = self.roughness * 3.;
        let (mut lo, mut hi) = (-range, range + (self.load / k).powf(2. / 3.));
        for _ in 0..32 {
            let mid = (lo + hi) * 0.5;
            let mean = height.iter().map(|h| force(h + mid)).sum::<f64>() / samples as f64;
            if mean < self.load { lo = mid } else { hi = mid }
        }
        height
            .into_iter()
            .map(|h| force(h + (lo + hi) * 0.5))
            .collect()
    }

    pub fn render(&self, at: Contact, air: &Air, samples: usize) -> Vec<f64> {
        response(at, air, self.force(at, samples), self.friction)
    }
}
pub(crate) fn response(at: Contact, air: &Air, force: Vec<f64>, friction: f64) -> Vec<f64> {
    let samples = force.len();
    let body = at.body;
    let n = body.normals[at.node];
    // Pick a well-conditioned unit tangent, then add Coulomb friction.
    let u = if n[2].abs() < 0.9 {
        [-n[1], n[0], 0.]
    } else {
        [0., -n[2], n[1]]
    };
    let len = u.iter().map(|x| x * x).sum::<f64>().sqrt();
    let d = [0, 1, 2].map(|k| -n[k] + friction * u[k] / len);
    let (re, im) = body.radiation(at.listener, air);
    let mut plan = FftPlanner::<f64>::new();
    let mut spectrum: Vec<_> = force.into_iter().map(|f| Complex::new(f, 0.)).collect();
    plan.plan_fft_forward(samples).process(&mut spectrum);
    let mut out = vec![Complex::default(); samples];
    // q'' + 2a q' + w0² q = phi F. Radiated pressure follows
    // acceleration, with one complex transfer coefficient per mode.
    for (k, m) in body.modes.iter().enumerate() {
        let phi = (0..3).map(|i| m.shape[3 * at.node + i] * d[i]).sum::<f64>();
        let natural = TAU * m.hz;
        let damping = m.loss * natural + 2. * m.radiation_decay;
        let gain = Complex::new(re[k], im[k]) * phi;
        for (j, v) in out.iter_mut().enumerate().take(samples / 2).skip(1) {
            let w = TAU * j as f64 * RATE / samples as f64;
            *v += gain * (-w * w) / Complex::new(natural * natural - w * w, damping * w);
        }
    }
    for i in 1..samples / 2 {
        out[i] *= spectrum[i];
        out[samples - i] = out[i].conj();
    }
    plan.plan_fft_inverse(samples).process(&mut out);
    out.into_iter().map(|z| z.re / samples as f64).collect()
}

/// Vertical dynamics of a steel ball moving over a periodic rough track.
/// The track moves underneath the sphere at a prescribed horizontal speed.
/// Contact acts at a fixed location on the resonator (a treadmill).
pub struct Rolling {
    pub speed: f64,
    pub radius: f64,
    pub roughness: f64,
    pub grain: f64,
    pub seed: u64,
}

impl Rolling {
    pub fn mass(&self) -> f64 {
        7800. * 2. * TAU * self.radius.powi(3) / 3.
    }

    pub fn force(&self, at: Contact, samples: usize) -> Vec<f64> {
        let m = at.body.material;
        let k = 4. / 3. * self.radius.sqrt()
            / ((1. - m.poisson.powi(2)) / m.contact_young + (1. - 0.29f64.powi(2)) / 200e9);
        let mass = self.mass();
        let height = Sliding {
            speed: self.speed,
            grain: self.grain,
            roughness: self.roughness,
            seed: self.seed,
            friction: 0.,
            load: mass * 9.81,
        }
        .height(samples);
        let dt = 1. / RATE;
        let mut v = 0.;
        let mut z = height[samples - 1] - (mass * 9.81 / k).powf(2. / 3.);
        let mut last = height[samples - 1];
        let mut result = vec![0.; samples];
        // Backward Euler for stiff unilateral contact. A normal impulse J
        // reduces free indentation by dt J/m. Solve the monotone residual.
        for _ in 0..3 {
            for (i, &h) in height.iter().enumerate() {
                let free = v - 9.81 * dt;
                let depth = h - z - dt * free;
                let approach = (h - last) / dt - free;
                let mut dv = 0.;
                if depth > 0. {
                    let (mut lo, mut hi) = (0., depth / dt);
                    for _ in 0..24 {
                        dv = (lo + hi) * 0.5;
                        let d = depth - dv * dt;
                        let force = k * d * d.sqrt() * (1. + 3. * (approach - dv)).max(0.);
                        if force * dt > dv * mass {
                            lo = dv
                        } else {
                            hi = dv
                        }
                    }
                }
                v = free + dv;
                z += dt * v;
                last = h;
                result[i] = mass * dv / dt;
            }
        }
        result
    }
    pub fn render(&self, at: Contact, air: &Air, samples: usize) -> Vec<f64> {
        response(at, air, self.force(at, samples), 0.)
    }
}
