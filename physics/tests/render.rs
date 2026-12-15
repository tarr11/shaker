use soundlab_physics::eigen::Options;
use soundlab_physics::material;
use soundlab_physics::render::{AIR, Object, Strike, Striker, centre_of_mass, strike};
use soundlab_physics::solid::solid_modes;
use soundlab_physics::voxel::Voxels;

fn block() -> Object {
    let mat = material::named("steel").unwrap();
    let s = solid_modes(
        &Voxels::block(20, 2, 2, 0.005),
        &mat,
        &Options {
            count: 30,
            ..Default::default()
        },
    )
    .unwrap();
    let (c, m) = centre_of_mass(&s.nodes, &s.node_mass);
    Object::new(
        s.nodes,
        s.faces,
        c,
        m,
        mat,
        s.modes.into_iter().map(|m| (m.hz, m.shape)).collect(),
        &AIR,
    )
}

#[test]
fn hits_match_the_javascript_prototype() {
    // tests/data/js-block-hits.json: the same steel bar struck at node 5 by the prototype (src/impact.js).
    let reference: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string("tests/data/js-block-hits.json").unwrap())
            .unwrap();
    let obj = block();
    let js_hz: Vec<f64> = reference["hz"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    for (m, h) in obj.modes.iter().zip(&js_hz) {
        assert!((m.hz / h - 1.0).abs() < 1e-6, "{} vs {h}", m.hz);
    }
    for (name, mat, radius, mass, speed) in [
        ("rod", "steel", 0.004, 0.02, 1.0),
        ("knuckle", "knuckle", 0.012, 0.06, 0.8),
        ("floor", "concrete", 0.01, f64::INFINITY, 2.0),
    ] {
        let r = strike(
            &obj,
            &Strike {
                node: 5,
                striker: Striker {
                    material: material::named(mat).unwrap(),
                    radius,
                    mass,
                },
                speed,
                listener: [0.3, 0.4, 0.5],
                seconds: 0.1,
                direction: None,
                substeps: 16,
                max_contact: 0.04,
            },
            &AIR,
        );
        let js: Vec<f64> = reference[name]["audio"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_f64().unwrap())
            .collect();
        let (mut err, mut pow) = (0.0, 0.0);
        for (a, b) in r.audio.iter().zip(&js) {
            err += (a - b).powi(2);
            pow += b * b;
        }
        let rel = (err / pow).sqrt();
        let js_contact = reference[name]["contactMs"].as_f64().unwrap();
        assert!(
            (r.contact_ms - js_contact).abs() < 0.01,
            "{name}: contact {} vs {js_contact} ms",
            r.contact_ms
        );
        // Measured: 0.2–0.4 % (about −50 dB), from the prototype's looser eigenvector convergence and from
        // repeated pitches coming out as different mixtures of the same pair.
        assert!(rel < 1e-2, "{name}: relative difference {rel}");
    }
}

#[test]
fn shared_force_is_reciprocal_and_drives_both_objects() {
    use soundlab_physics::render::{Contact, RATE, collide};
    let bar = block();
    let board = bar.retune(material::named("pine").unwrap(), 2., 20000., &AIR);
    let a = Contact {
        body: &bar,
        node: 5,
        listener: [0., 0., 1.],
    };
    let b = Contact {
        body: &board,
        node: 12,
        listener: [0., 1., 0.],
    };
    let ab = collide(a, b, 0.005, 0.8, 0.35, &AIR);
    let ba = collide(b, a, 0.005, 0.8, 0.35, &AIR);
    let compare = |x: &[f64], y: &[f64]| {
        let energy = x.iter().map(|s| s * s).sum::<f64>();
        let diff = x.iter().zip(y).map(|(s, t)| (s - t).powi(2)).sum::<f64>();
        assert!(
            energy > 1e-12 && diff / energy < 1e-16,
            "energy={energy}, residual={diff}"
        );
    };
    compare(&ab.first.force, &ba.first.force);
    compare(&ab.first.audio, &ba.second_audio);
    compare(&ab.second_audio, &ba.first.audio);
    assert!(ab.rebound > 0. && ab.rebound < 0.8);
    let impulse = ab.first.force.iter().sum::<f64>() / RATE;
    let change = impulse * (1. / bar.mass + 1. / board.mass);
    assert!((change - 0.8 - ab.rebound).abs() < 1e-9);
}

#[test]
fn sliding_load_and_periodicity() {
    use soundlab_physics::{friction::Sliding, render::Contact};
    let o = block();
    let at = Contact {
        body: &o,
        node: 5,
        listener: [0., 0., 1.],
    };
    let mut slide = Sliding {
        speed: 0.5,
        load: 1.5,
        grain: 0.0015,
        roughness: 0.000025,
        friction: 0.45,
        seed: 1,
    };
    let force = slide.force(at, 4800);
    assert!(force.iter().all(|&f| f >= 0.));
    assert!((force.iter().sum::<f64>() / 4800. - slide.load).abs() < 1e-6);
    let signal = slide.render(at, &AIR, 4800);
    assert!(signal.iter().map(|x| x * x).sum::<f64>() > 1e-9);
    assert!(signal.iter().sum::<f64>().abs() < 1e-8);
    let max_step = signal
        .windows(2)
        .map(|w| (w[0] - w[1]).abs())
        .fold(0., f64::max);
    assert!((signal[0] - signal[4799]).abs() < max_step);
    slide.roughness = 0.;
    let flat = slide.render(at, &AIR, 4800);
    assert!(flat.iter().all(|x| x.abs() < 1e-10));
}

#[test]
fn rolling_ball_weight_and_liftoff() {
    use soundlab_physics::{friction::Rolling, render::Contact};
    let o = block();
    let at = Contact {
        body: &o,
        node: 5,
        listener: [0., 0., 1.],
    };
    let mut roll = Rolling {
        speed: 1.,
        radius: 0.01,
        roughness: 0.,
        grain: 0.0025,
        seed: 42,
    };
    let weight = roll.mass() * 9.81;
    let flat = roll.force(at, 4800);
    assert!(flat.iter().all(|f| (f - weight).abs() < weight * 1e-4));
    roll.roughness = 0.000007;
    let force = roll.force(at, 48000);
    assert!(force.contains(&0.));
    assert!(force.iter().all(|f| *f >= 0.));
    assert!((force.iter().sum::<f64>() / 48000. - weight).abs() < weight * 0.02);
    let a = roll.render(at, &AIR, 4800);
    assert!(a.iter().map(|v| v * v).sum::<f64>() > 1e-12);
    roll.speed = 0.5;
    assert_ne!(a, roll.render(at, &AIR, 4800));
}
