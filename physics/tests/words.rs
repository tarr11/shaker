use soundlab_physics::studio::{library, words::describe};

#[test]
fn create_and_edit() {
    let base = library().remove(0);
    let pipe = describe(
        &base,
        "A 40cm steel pipe with 5 mm walls, rubber mallet at 1.2 m/s in a glass hall",
    )
    .unwrap();
    assert_eq!(pipe.name, "Pipe");
    assert_eq!(pipe.material, "steel");
    assert_eq!(pipe.wall_mm, 5.);
    assert_eq!(pipe.size_mm, 400.);
    assert_eq!(pipe.speed, 1.2);
    assert_eq!(pipe.striker, "mallet");
    assert!(pipe.room.is_some());
    let larger = describe(&pipe, "double the size and make it brass").unwrap();
    assert_eq!(larger.wall_mm, 10.);
    assert_eq!(larger.size_mm, 800.);
    assert_eq!(larger.material, "brass");
    assert_eq!(larger.obj, pipe.obj);
    let pair = describe(&larger, "against a bowl").unwrap();
    assert_eq!(pair.partner.as_ref().unwrap().name, "Bowl");
    assert_eq!(
        describe(&pair, "drop on the floor").unwrap().striker,
        "drop"
    );
    assert!(describe(&base, "100 mm silver goblet").is_err());
    assert!(describe(&base, "1 cm pipe").is_err());
}

#[test]
fn seal_and_reopen() {
    use soundlab_physics::studio::{library, usd, words};
    let r = words::describe(&library()[0], "sealed cardboard box 3 mm wall").unwrap();
    assert!(r.shell && r.sealed && r.name == "Case" && r.material == "cardboard");
    let restored = usd::read(usd::write(&r).unwrap().into_bytes())
        .unwrap()
        .remove(0);
    assert!(restored.sealed);
    assert!(!words::describe(&r, "unsealed").unwrap().sealed);
    assert!(!words::describe(&r, "grid").unwrap().sealed);
}

#[test]
fn local_axes_preserve_strike_and_usd_geometry() {
    use soundlab_physics::studio::{Recipe, usd};
    let dimensions = |r: &Recipe| {
        let mut mm = [0_f64; 3];
        for (i, x) in r.mesh().unwrap().into_iter().enumerate() {
            mm[i % 3] = mm[i % 3].max(x.abs() * 2. * r.size_mm);
        }
        mm.map(|v| v.round() as usize)
    };
    let base = describe(&library()[0], "oak board").unwrap();
    let reshaped = describe(&base, "make it 60 cm wide, 2 cm high and 12 cm deep").unwrap();
    assert_eq!(dimensions(&reshaped), [600, 20, 120]);
    assert_eq!(base.obj, reshaped.obj);
    assert!((reshaped.point[0] - base.point[0]).abs() < 1e-10);
    assert!((reshaped.point[2] * 600. / 120. - base.point[2] * 450. / 148.).abs() < 1e-10);
    let taller = describe(&reshaped, "80 cm tall").unwrap();
    assert_eq!(dimensions(&taller), [600, 800, 120]);
    let reset = taller.reshape(None).unwrap();
    assert_eq!(dimensions(&reset), [800, 57, 263]);
    assert!(reset.proportions.is_none());
    let imported = usd::read(usd::write(&reshaped).unwrap().into_bytes())
        .unwrap()
        .remove(0);
    assert_eq!(dimensions(&imported), [600, 20, 120]);
    assert!(describe(&base, "0 mm deep").is_err());
    assert!(describe(&base, "double and 6 cm wide").is_err());
    let plane = Recipe {
        obj: "v 0 0 0\nv 1 0 0\nv 1 1 0\nf 1 2 3\n".into(),
        ..base
    };
    assert!(describe(&plane, "10 cm deep").is_err());
    assert_eq!(
        dimensions(&describe(&plane, "10 cm wide").unwrap()),
        [100, 450, 0]
    );
}
