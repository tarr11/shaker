use soundlab_physics::studio::{Recipe, Studio, library};
use std::io::{Cursor, Read};
use zip::ZipArchive;

fn bar() -> Recipe {
    library().pop().unwrap()
}

#[test]
fn recipe_is_self_contained() {
    let mut r = bar();
    r.point = [0.; 3];
    let restored: Recipe = serde_json::from_str(&serde_json::to_string(&r).unwrap()).unwrap();
    let mut s = Studio::default();
    let (a, info) = s.render(&r).unwrap();
    assert!(info["peak_pa"].as_f64().unwrap() > 0.);
    assert_eq!(s.render(&restored).unwrap().0, a);
    r.speed *= 0.5;
    let (b, next) = s.render(&r).unwrap();
    assert_eq!(info["solve_seconds"], next["solve_seconds"]);
    assert_ne!(a, b);
    r.size_mm *= 2.;
    let (_, larger) = s.render(&r).unwrap();
    let ratio = larger["first_hz"].as_f64().unwrap() / info["first_hz"].as_f64().unwrap();
    assert!((ratio - 0.5).abs() < 0.001);
}

#[test]
fn pack_contains_calibrated_variants() {
    let r = bar();
    let mut studio = Studio::default();
    let mut zip = ZipArchive::new(Cursor::new(studio.pack(&r).unwrap())).unwrap();
    assert_eq!(zip.len(), 14);
    let manifest: serde_json::Value =
        serde_json::from_reader(zip.by_name("manifest.json").unwrap()).unwrap();
    assert_eq!(
        serde_json::from_reader::<_, Recipe>(zip.by_name("recipe.json").unwrap()).unwrap(),
        r
    );
    let mut variants = std::collections::HashSet::new();
    for clip in manifest["clips"].as_array().unwrap() {
        let mut wav = vec![];
        zip.by_name(clip["file"].as_str().unwrap())
            .unwrap()
            .read_to_end(&mut wav)
            .unwrap();
        assert_eq!(&wav[..4], b"RIFF");
        assert_eq!(wav[34], 24);
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 48000);
        assert!(wav[44..].iter().any(|&x| x != 0));
        variants.insert(wav);
    }
    assert_eq!(variants.len(), 12);
}

#[test]
fn reject_broken_inputs() {
    let mut r = bar();
    for obj in [
        "",
        "v 1 0 0\nf 0 0 0",
        "v NaN 0 0\nf 1 1 1",
        "v 0 0 0\nf 1 1 1",
    ] {
        r.obj = obj.to_string();
        assert!(r.mesh().is_err());
    }
    let mut r = bar();
    r.size_mm = 0.;
    assert!(r.validate().is_err());
    r = bar();
    r.wall_mm = 1e10;
    assert!(r.validate().is_err());
}

#[test]
fn bounce_spacing_and_paired_stems() {
    let mut r = bar();
    r.striker = "drop".into();
    r.speed = 1.5;
    let mut s = Studio::default();
    let (_, meta) = s.render(&r).unwrap();
    let t = meta["impact_times"].as_array().unwrap();
    assert!(t.len() >= 3, "{meta}");
    let intervals: Vec<_> = t
        .windows(2)
        .map(|w| w[1].as_f64().unwrap() - w[0].as_f64().unwrap())
        .collect();
    assert!(intervals.windows(2).all(|v| v[0] > v[1] && v[1] > 0.));
    r.striker = "pair".into();
    r.partner = Some(Box::new(library().remove(3)));
    let mut zip = ZipArchive::new(Cursor::new(s.pack(&r).unwrap())).unwrap();
    assert_eq!(zip.len(), 11);
    let mut pcm = |suffix: &str| {
        let mut wav = Vec::new();
        zip.by_name(&format!("pair_medium{suffix}.wav"))
            .unwrap()
            .read_to_end(&mut wav)
            .unwrap();
        wav[44..]
            .chunks_exact(3)
            .map(|b| i32::from_le_bytes([0, b[0], b[1], b[2]]) >> 8)
            .collect::<Vec<_>>()
    };
    let (a, b, mix) = (pcm("_a"), pcm("_b"), pcm(""));
    assert_eq!(a.len(), mix.len());
    assert_eq!(b.len(), mix.len());
    assert!(
        a.iter()
            .zip(b)
            .zip(mix)
            .all(|((a, b), m)| (a + b - m).abs() <= 1)
    );
}

#[test]
fn recover_material_from_one_mode() {
    use soundlab_physics::studio::{Measurement, usd};
    let mut r = bar();
    let mut s = Studio::default();
    let (_, before) = s.render(&r).unwrap();
    let obs = Measurement {
        first_hz: before["first_hz"].as_f64().unwrap() * 0.8,
        mass_kg: Some(before["mass_kg"].as_f64().unwrap() * 1.2),
        t60_seconds: Some(0.45),
    };
    r.properties = Some(s.fit(&r, &obs).unwrap());
    let (_, after) = s.render(&r).unwrap();
    assert!((after["first_hz"].as_f64().unwrap() / obs.first_hz - 1.).abs() < 1e-5);
    assert!((after["mass_kg"].as_f64().unwrap() - obs.mass_kg.unwrap()).abs() < 1e-6);
    assert!((after["first_t60"].as_f64().unwrap() - 0.45).abs() < 1e-5);
    let copy = usd::read(usd::write(&r).unwrap().into_bytes())
        .unwrap()
        .remove(0);
    assert_eq!(copy.properties, r.properties);
    assert!(
        s.fit(
            &r,
            &Measurement {
                mass_kg: Some(0.001),
                ..obs
            }
        )
        .is_err()
    );
}

#[test]
fn suspect_geometry_is_reported() {
    let mut r = bar();
    r.obj.push_str("\nf 1 2 6 5");
    let (_, info) = Studio::default().render(&r).unwrap();
    assert!(
        info["warnings"]
            .as_array()
            .unwrap()
            .iter()
            .any(|w| w.as_str().unwrap().contains("collapsed walls"))
    );
}

#[test]
fn infer_wall_from_mass() {
    let mut r = library().remove(2);
    // The nominal pipe is 360 mm long, 36 mm mid-radius and 5 mm thick.
    let expected = std::f64::consts::TAU * 0.036 * 0.36 * 0.005 * 7850.;
    let fit = r.fit_wall(expected).unwrap();
    r.wall_mm = fit["wall_mm"].as_f64().unwrap();
    assert!((r.wall_mm - 5.).abs() < 1.5);
    let (_, m) = Studio::default().render(&r).unwrap();
    assert!((m["mass_kg"].as_f64().unwrap() - expected).abs() < expected * 0.05);
    assert!(r.fit_wall(150.).is_err());
}

#[test]
fn ultrasonic_ring_still_has_a_contact_transient() {
    let mut r = bar();
    r.material = "diamond".into();
    r.size_mm = 20.;
    let mut studio = Studio::default();
    let (_, meta) = studio.render(&r).unwrap();
    assert_eq!(meta["modes"], 0);
    assert_eq!(meta["first_hz"], serde_json::Value::Null);
    assert!(meta["peak_pa"].as_f64().unwrap() > 0.);
    r.striker = "scrape".into();
    assert!(studio.render(&r).is_err());
}

#[test]
fn cache_tracks_body_but_not_contact() {
    let mut studio = Studio::default();
    let mut r = bar();
    let (first, a) = studio.render(&r).unwrap();
    assert_eq!(a["cached"], false);
    let original = r.clone();
    r.material = "steel".into();
    let (_, b) = studio.render(&r).unwrap();
    assert_eq!(b["cached"], false);
    assert_ne!(a["mass_kg"], b["mass_kg"]);
    let (again, c) = studio.render(&original).unwrap();
    assert_eq!(c["cached"], true);
    assert_eq!(first, again);
    r.speed = 1.2;
    r.point = [0., 0., 0.];
    assert_eq!(studio.render(&r).unwrap().1["cached"], true);
}

#[test]
fn bead_traverses_the_cavity() {
    let mut r = library().into_iter().find(|r| r.name == "Case").unwrap();
    r.striker = "rattle".into();
    r.speed = 2.0;
    let mut studio = Studio::default();
    let (wave, meta) = studio.render(&r).unwrap();
    let times: Vec<f64> = serde_json::from_value(meta["impact_times"].clone()).unwrap();
    assert!(times.len() >= 3, "{times:?}");
    assert!(times.windows(3).all(|t| t[2] - t[1] > t[1] - t[0]));
    r.speed = 1.0;
    let (slow, next) = studio.render(&r).unwrap();
    assert!(next["impact_times"][1].as_f64().unwrap() > times[1]);
    assert_ne!(wave, slow);
}

#[test]
fn water_bank_is_dry_and_reproducible() {
    use soundlab_physics::water::presets;
    let mut r = presets().pop().unwrap();
    r.seed = u32::MAX;
    r.room = Some(soundlab_physics::studio::words::spaces()[2].1.clone());
    let mut zip = ZipArchive::new(Cursor::new(r.bank(false).unwrap())).unwrap();
    let m: serde_json::Value =
        serde_json::from_reader(zip.by_name("manifest.json").unwrap()).unwrap();
    assert_eq!(m["dry"], true);
    assert_eq!(m["bits"], 24);
    assert_eq!(m["clips"][1]["seed"], 0);
    r.room = None;
    let mut first = vec![];
    zip.by_name("flow_00.wav")
        .unwrap()
        .read_to_end(&mut first)
        .unwrap();
    assert_eq!(first, r.render().unwrap().0);
    let mut second = vec![];
    zip.by_name("flow_01.wav")
        .unwrap()
        .read_to_end(&mut second)
        .unwrap();
    assert_ne!(first, second);
}

#[test]
fn thin_pipe_keeps_the_full_circumference() {
    let mut r = library().remove(2);
    let expected = std::f64::consts::TAU * 0.036 * 0.36 * 0.005 * 7850.;
    for detailed in [false, true] {
        r.detail = detailed;
        let (_, info) = Studio::default().render(&r).unwrap();
        assert!((info["mass_kg"].as_f64().unwrap() / expected - 1.).abs() < 0.05);
        assert!(!info["warnings"].to_string().contains("disconnected"));
    }
}

#[test]
fn microphone_changes_audio_but_not_modes_or_dry_bank() {
    let mut studio = Studio::default();
    let mut r = bar();
    let (reference, a) = studio.render(&r).unwrap();
    let bank = studio.pack(&r).unwrap();
    r.receiver = Some([0., 1., 0.]);
    let (other, b) = studio.render(&r).unwrap();
    assert_ne!(reference, other);
    assert_eq!(a["first_hz"], b["first_hz"]);
    assert_eq!(b["cached"], true);
    let oriented = studio.pack(&r).unwrap();
    let first = |bytes| {
        let mut z = ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut wav = vec![];
        z.by_name("rod_medium.wav")
            .unwrap()
            .read_to_end(&mut wav)
            .unwrap();
        wav
    };
    assert_eq!(first(bank), first(oriented));
    let usd = soundlab_physics::studio::usd::write(&r).unwrap();
    let back = soundlab_physics::studio::usd::read(usd.into_bytes()).unwrap();
    assert_eq!(back[0].receiver, r.receiver);
    r.receiver = Some([0.; 3]);
    assert!(r.validate().is_err());
}
