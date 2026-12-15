//! Measure isolated impacts. Spectral maxima are candidates, never an automatic
//! assignment of recording peaks to the object's simulated mode numbers.
use anyhow::{Result, ensure};
use rustfft::{FftPlanner, num_complex::Complex};
use serde::Serialize;
use std::{f64::consts::TAU, io::Cursor};

#[derive(Serialize, serde::Deserialize, Debug)]
pub struct Peak {
    pub hz: f64,
    pub relative_db: f64,
    pub t60_seconds: Option<f64>,
}

pub fn wav(bytes: &[u8]) -> Result<Vec<Peak>> {
    let mut reader = hound::WavReader::new(Cursor::new(bytes))?;
    let spec = reader.spec();
    ensure!(
        (8000..=192000).contains(&spec.sample_rate),
        "Expected 8–192 kHz audio"
    );
    ensure!(
        (1..=8).contains(&spec.channels),
        "Expected one to eight channels"
    );
    let frames = reader.duration() as usize;
    let rate = spec.sample_rate as usize;
    ensure!(
        frames >= rate / 10 && frames <= rate * 15,
        "Use an isolated hit between 0.1 and 15 seconds"
    );
    let channels = spec.channels as usize;
    let x = match spec.sample_format {
        hound::SampleFormat::Int => reader
            .samples::<i32>()
            .step_by(channels)
            .map(|v| v.map(|s| s as f64))
            .collect::<Result<Vec<_>, _>>()?,
        hound::SampleFormat::Float => reader
            .samples::<f32>()
            .step_by(channels)
            .map(|v| v.map(|s| s as f64))
            .collect::<Result<Vec<_>, _>>()?,
    };
    ensure!(x.iter().all(|v| v.is_finite()), "Nonfinite audio sample");
    let peak = x.iter().map(|v| v.abs()).fold(0., f64::max);
    let start = x
        .iter()
        .position(|v| v.abs() > peak * 0.12)
        .ok_or_else(|| anyhow::anyhow!("Recording is silent"))?;
    let rate = rate as f64;
    let n = (rate as usize * 2).next_power_of_two();
    let x = &x[start..(start + n).min(x.len())];
    ensure!(
        x.len() >= rate as usize / 16,
        "Too little audio after the impact"
    );
    let mut buf = vec![Complex::default(); n];
    for (i, &v) in x.iter().enumerate() {
        let fade = 0.5 + 0.5 * (std::f64::consts::PI * i as f64 / x.len() as f64).cos();
        buf[i].re = v * fade / peak;
    }
    FftPlanner::new().plan_fft_forward(n).process(&mut buf);
    let power: Vec<_> = buf[..n / 2]
        .iter()
        .map(|z| 10. * (1e-30 + z.norm_sqr()).log10())
        .collect();
    let hz = rate / n as f64;
    let radius = (75. / hz) as usize;
    let mut candidates = Vec::new();
    for k in (40. / hz).ceil() as usize..((20000. / hz) as usize).min(n / 2 - 1) {
        if power[k] <= power[k - 1] || power[k] < power[k + 1] {
            continue;
        }
        candidates.push(k);
    }
    candidates.sort_by(|&a, &b| power[b].total_cmp(&power[a]));
    let mut peaks: Vec<Peak> = vec![];
    let mut reference = None;
    for k in candidates.into_iter().take(256) {
        if peaks.len() == 20 {
            break;
        }
        if peaks.iter().any(|p| (p.hz - k as f64 * hz).abs() < 8.) {
            continue;
        }
        let mut local = power[k.saturating_sub(radius)..(k + radius + 1).min(power.len())].to_vec();
        let middle = local.len() / 2;
        let median = *local.select_nth_unstable_by(middle, f64::total_cmp).1;
        if power[k] - median < 10. {
            continue;
        }
        let db = power[k] - *reference.get_or_insert(power[k]);
        if db < -45. {
            break;
        }
        let frac =
            0.5 * (power[k - 1] - power[k + 1]) / (power[k - 1] - 2. * power[k] + power[k + 1]);
        let f = (k as f64 + frac) * hz;
        peaks.push(Peak {
            hz: f,
            relative_db: db,
            t60_seconds: decay(x, rate, f),
        });
    }
    ensure!(
        !peaks.is_empty(),
        "No isolated resonances found. Try a dry recording of a ringing prop."
    );
    peaks.sort_by(|a, b| a.hz.total_cmp(&b.hz));
    Ok(peaks)
}

/// Regress narrowband amplitude in dB until the initial 35 dB drop. Reject
/// short, noisy or rising envelopes instead of inventing a decay time.
fn decay(x: &[f64], rate: f64, f: f64) -> Option<f64> {
    let window = (rate * 0.04).round() as usize;
    let hop = (rate * 0.01).round() as usize;
    let kernel: Vec<_> = (0..window)
        .map(|i| {
            let weight = 0.5 - 0.5 * (TAU * i as f64 / window as f64).cos();
            Complex::from_polar(weight, TAU * f * i as f64 / rate)
        })
        .collect();
    let mut start = None;
    let (mut n, mut sx, mut sy, mut sxy, mut sxx, mut syy) = (0., 0., 0., 0., 0., 0.);
    for (i, frame) in x.windows(window).step_by(hop).enumerate() {
        let z: Complex<f64> = frame.iter().zip(&kernel).map(|(&a, &b)| b * a).sum();
        let y = 10. * (z.norm_sqr() + 1e-30).log10();
        let t = (i * hop) as f64 / rate;
        if y < *start.get_or_insert(y) - 35. {
            break;
        }
        n += 1.;
        sx += t;
        sy += y;
        sxy += t * y;
        sxx += t * t;
        syy += y * y;
    }
    if n < 5. {
        return None;
    }
    let cov = n * sxy - sx * sy;
    let var = n * sxx - sx * sx;
    let r2 = cov * cov / (var * (n * syy - sy * sy));
    let t60 = -60. * var / cov;
    (r2 >= 0.92 && (0.005..=60.).contains(&t60) && 60. * sx * 2. / n / t60 >= 10.).then_some(t60)
}
