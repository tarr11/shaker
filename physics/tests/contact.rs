use soundlab_physics::studio::{Recipe, Studio, library, usd};

fn set(r: &mut Recipe, key: &str, value: f64) {
    r.contacts
        .entry(r.striker.clone())
        .or_default()
        .insert(key.into(), value);
}

#[test]
fn contact_properties_roundtrip_and_validate() {
    let mut r = library().remove(0);
    r.striker = "rod".into();
    set(&mut r, "mass_g", 35.);
    r.striker = "roll".into();
    set(&mut r, "diameter_mm", 18.);
    set(&mut r, "seed", 4.);
    let out = usd::write(&r).unwrap();
    let read = usd::read(out.into_bytes()).unwrap().remove(0);
    assert_eq!(read.contacts, r.contacts);
    assert_eq!(read.striker, r.striker);
    set(&mut r, "seed", 0.2);
    assert!(r.validate().is_err());
    set(&mut r, "seed", 12.);
    set(&mut r, "diameter_mm", 0.);
    assert!(r.validate().is_err());
    set(&mut r, "diameter_mm", 15.);
    set(&mut r, "mass_g", 2.);
    assert!(r.validate().is_err());
}

#[test]
fn changing_contact_preserves_the_resonator() {
    let mut r = library().remove(0);
    let mut studio = Studio::default();
    for (tool, key, value) in [
        ("rod", "mass_g", 38.),
        ("mallet", "radius_mm", 12.),
        ("roll", "diameter_mm", 32.),
        ("rub", "friction", 0.8),
        ("scrape", "load_n", 0.8),
        ("rattle", "diameter_mm", 12.),
        ("drop", "radius_mm", 5.),
    ] {
        r.striker = tool.into();
        let (before, body) = studio.render(&r).unwrap();
        set(&mut r, key, value);
        let (after, changed) = studio.render(&r).unwrap();
        assert_eq!(changed["cached"], true);
        assert_eq!(body["first_hz"], changed["first_hz"]);
        assert_ne!(before, after, "{tool}");
        if tool == "rattle" {
            assert_ne!(body["impact_times"], changed["impact_times"]);
        }
    }
}
