//! Small editable examples. The surfaces are embedded in each saved recipe.
use super::Recipe;
use std::{f64::consts::TAU, fmt::Write};

fn lathe(profile: &[(f64, f64)]) -> String {
    let mut obj = String::new();
    let n = 48;
    for (i, &(y, r)) in profile.iter().enumerate() {
        for j in 0..n {
            let a = TAU * j as f64 / n as f64;
            writeln!(obj, "v {:.6} {y} {:.6}", r * a.cos(), r * a.sin()).unwrap();
        }
        if i > 0 {
            for j in 0..n {
                let a = (i - 1) * n + j + 1;
                let b = (i - 1) * n + (j + 1) % n + 1;
                writeln!(obj, "f {a} {} {} {b}", a + n, b + n).unwrap();
            }
        }
    }
    obj
}

fn block(x: u32, y: u32, z: u32) -> String {
    format!(
        "v 0 0 0
v {x} 0 0
v {x} {y} 0
v 0 {y} 0
v 0 0 {z}
v {x} 0 {z}
v {x} {y} {z}
v 0 {y} {z}
f 4 3 2 1
f 5 6 7 8
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8"
    )
}

pub fn library() -> Vec<Recipe> {
    [
        (
            "Bowl",
            "ceramic",
            180.,
            7.,
            lathe(&[
                (0., 0.),
                (0., 36.),
                (6., 49.),
                (18., 63.),
                (39., 79.),
                (56., 87.),
                (66., 90.),
            ]),
        ),
        (
            "Bottle",
            "glass",
            225.,
            4.,
            lathe(&[
                (0., 0.),
                (0., 31.),
                (6., 35.),
                (135., 35.),
                (147., 32.),
                (168., 17.),
                (178., 13.),
                (216., 13.),
                (218., 16.),
                (225., 16.),
            ]),
        ),
        ("Pipe", "steel", 360., 5., lathe(&[(0., 36.), (360., 36.)])),
        ("Board", "oak", 450., 0., block(450, 32, 148)),
        ("Tile", "ceramic", 220., 0., block(220, 16, 170)),
        ("Case", "plastic", 300., 6., block(300, 160, 210)),
        (
            "Cup",
            "ceramic",
            110.,
            5.,
            lathe(&[(0., 0.), (0., 34.), (8., 38.), (110., 44.)]),
        ),
        (
            "Bell",
            "brass",
            160.,
            6.,
            lathe(&[
                (0., 80.),
                (10., 77.),
                (23., 67.),
                (45., 57.),
                (95., 48.),
                (109., 41.),
                (119., 31.),
                (125., 0.),
            ]),
        ),
        ("Brick", "concrete", 215., 0., block(215, 65, 103)),
        ("Pane", "glass", 520., 0., block(520, 320, 16)),
        (
            "Pot",
            "ceramic",
            260.,
            12.,
            lathe(&[
                (0., 0.),
                (0., 75.),
                (160., 120.),
                (162., 130.),
                (190., 130.),
            ]),
        ),
        (
            "Disc",
            "steel",
            190.,
            0.,
            lathe(&[(0., 0.), (0., 95.), (14., 95.), (14., 0.)]),
        ),
        (
            "Carton",
            "cardboard",
            360.,
            3.,
            block(360, 180, 200).replace("f 3 4 8 7", "v 0 225 -150\nv 360 225 -150\nf 4 3 10 9"),
        ),
        ("Bar", "aluminium", 380., 0., block(380, 38, 47)),
    ]
    .into_iter()
    .map(|(name, material, size_mm, wall_mm, obj)| Recipe {
        version: 1,
        partner: None,
        receiver: None,
        contacts: Default::default(),
        facing: None,
        proportions: None,
        properties: None,
        room: None,
        name: name.into(),
        material: material.into(),
        size_mm,
        wall_mm,
        obj,
        point: match name {
            "Bowl" => [0.25, 0.18, 0.43],
            "Bottle" => [0.0, 0.0, 0.155],
            "Pipe" => [0., 0.28, 0.1],
            "Case" => [0.28, 0.267, 0.03],
            "Cup" => [0., 0.36, 0.39],
            "Bell" => [0., -0.34, 0.48],
            "Brick" => [0.27, 0.15, 0.1],
            "Pane" => [0.24, 0.2, 0.015],
            "Pot" => [0., 0.31, 0.5],
            "Disc" => [0.28, 0.037, 0.26],
            "Carton" => [0.31, 0.27, -0.4],
            "Bar" => [0.28, 0.05, 0.03],
            _ => [0.28, 0.036, 0.03],
        },
        striker: "rod".into(),
        speed: 0.65,
        detail: false,
        shell: name == "Carton",
        sealed: false,
        crease_n: if name == "Carton" { 4. } else { 0. },
    })
    .collect()
}
