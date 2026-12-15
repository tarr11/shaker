use soundlab_physics::{
    render::{AIR, RATE},
    room::{Room, convolve},
};

fn room() -> Room {
    Room {
        size: [6., 5., 3.],
        source: [1., 1., 1.],
        stereo: None,
        listener: [3., 1., 1.],
        absorption: [1.; 6],
    }
}
#[test]
fn direct_and_reflected_pressure_and_time() {
    let mut r = room();
    let ir = r.impulse().unwrap();
    let direct = 2. * RATE / AIR.speed;
    assert!((ir.iter().sum::<f64>() - 0.5).abs() < 1e-9);
    let arrival = ir
        .iter()
        .enumerate()
        .map(|(i, x)| i as f64 * x)
        .sum::<f64>()
        * 2.;
    assert!((arrival - direct).abs() < 1e-8);
    // One wall returns half the pressure over a four metre path.
    r.absorption[0] = 0.75;
    let ir = r.impulse().unwrap();
    assert!((ir.iter().sum::<f64>() - 0.625).abs() < 1e-9);
    assert!((ir.len() as f64 - 2. * direct).abs() < 2.);
    std::mem::swap(&mut r.listener, &mut r.source);
    assert_eq!(ir, r.impulse().unwrap());
}

#[test]
fn preserves_tail() {
    let y = convolve(&[1., 2., 3.], &[1., 0., -0.5]);
    assert_eq!(y.len(), 5);
    for (a, b) in y.iter().zip([1., 2., 2.5, -1., -1.5]) {
        assert!((a - b).abs() < 1e-10)
    }
}

#[test]
fn invalid_geometry() {
    let mut r = room();
    r.source = r.listener;
    assert!(r.impulse().is_err());
    r.source[0] = 20.;
    assert!(r.impulse().is_err());
}

#[test]
fn arrival_report_matches_reflected_path() {
    let mut room = soundlab_physics::room::Room {
        size: [5., 4., 3.],
        source: [1., 2., 1.],
        stereo: None,
        listener: [3., 2., 1.],
        absorption: [1.; 6],
    };
    room.absorption[0] = 0.75;
    let paths = room.arrivals().unwrap();
    assert_eq!(paths.len(), 2);
    assert_eq!(paths[0].surface, "Direct");
    assert_eq!(paths[1].surface, "Left");
    assert_eq!(paths[1].distance_m, 4.);
    assert!((paths[1].relative_db + 12.0412).abs() < 0.0001);
    assert_eq!(paths[0].delay_ms * 2., paths[1].delay_ms);
}

#[test]
fn stereo_time_level_orientation_and_float_layout() {
    use soundlab_physics::room::Stereo;
    let mut r = room();
    r.stereo = Some(Stereo {
        spacing_cm: 40.,
        facing_deg: 0.,
    });
    let samples = r.record(&[1.], false).unwrap();
    let wav = r.response_wav().unwrap();
    assert_eq!(u16::from_le_bytes(wav[22..24].try_into().unwrap()), 2);
    assert_eq!(
        u32::from_le_bytes(wav[44..48].try_into().unwrap()) as usize,
        samples.len() / 2
    );
    assert_eq!(wav.len(), 56 + samples.len() * 4);
    for (ch, d) in [1.8, 2.2].into_iter().enumerate() {
        let signal = samples.iter().skip(ch).step_by(2);
        let gain = signal.clone().sum::<f64>();
        let delay = signal.enumerate().map(|(i, x)| i as f64 * x).sum::<f64>() / gain;
        assert!((gain - 1. / d).abs() < 1e-8);
        assert!((delay - d * RATE / AIR.speed).abs() < 1e-7);
    }
    r.stereo.as_mut().unwrap().facing_deg = 180.;
    let reversed = r.record(&[1.], false).unwrap();
    for (frame, back) in samples.chunks_exact(2).zip(reversed.chunks_exact(2)) {
        assert!((frame[0] - back[1]).abs() < 1e-10 && (frame[1] - back[0]).abs() < 1e-10);
    }
}
#[test]
fn stereo_validation_and_periodic_wrapping() {
    use soundlab_physics::room::Stereo;
    let mut r = room();
    r.stereo = Some(Stereo {
        spacing_cm: 40.,
        facing_deg: 0.,
    });
    let looped = r.record(&[1., 1., 1.], true).unwrap();
    assert_eq!(looped.len(), 6);
    for pair in looped.chunks_exact(2) {
        assert!((pair[0] - 1. / 1.8).abs() < 1e-10);
        assert!((pair[1] - 1. / 2.2).abs() < 1e-10);
    }
    r.listener[0] = 1.4;
    assert!(r.validate().is_err());
    r.listener[0] = 0.2;
    assert!(r.validate().is_err());
    r.listener[0] = 3.;
    r.stereo.as_mut().unwrap().spacing_cm = -1.;
    assert!(r.validate().is_err());
}
