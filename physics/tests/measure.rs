use soundlab_physics::{measure, render};
use std::f64::consts::TAU;

#[test]
fn two_damped_modes_and_leading_silence() {
    let mut x = vec![0.; 9600];
    for i in 0..48000 {
        let t = i as f64 / 48000.;
        x.push(
            (TAU * 1200.3 * t).sin() * (-1000f64.ln() * t / 0.8).exp()
                + 0.8 * (TAU * 2520.9 * t).sin() * (-1000f64.ln() * t / 0.4).exp(),
        );
    }
    let peaks = measure::wav(&render::wav24_calibrated(&x)).unwrap();
    for (hz, t60) in [(1200.3, 0.8), (2520.9, 0.4)] {
        let peak = peaks.iter().find(|p| (p.hz - hz).abs() < 0.1).unwrap();
        assert!((peak.t60_seconds.unwrap() - t60).abs() < 0.01);
    }
}
#[test]
fn refuses_silence_and_truncated_input() {
    assert!(measure::wav(&render::wav24_calibrated(&vec![0.; 48000])).is_err());
    assert!(measure::wav(b"RIFF").is_err());
}
