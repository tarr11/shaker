use soundlab_physics::{eigen::Options, material::named, shell::Shell};
use std::f64::consts::TAU;
#[test]
fn free_square_plate() {
    let mut m = named("aluminium").unwrap();
    m.poisson = 0.3;
    let (a, h) = (0.3, 0.003);
    let sheet = square(a, h);
    let result = sheet
        .solve(
            &m,
            &Options {
                count: 5,
                ..Default::default()
            },
        )
        .unwrap();
    let k = (m.young * h * h / (12. * (1. - m.poisson.powi(2)) * m.density)).sqrt() / (TAU * a * a);
    assert!((result.mass - m.density * h * a * a).abs() < 1e-9);
    for (j, lambda) in [13.47, 19.60, 24.27, 34.80, 34.80].iter().enumerate() {
        let ratio = result.modes[j].hz / (k * lambda);
        assert!((ratio - 1.).abs() < 0.015, "plate {j} ratio {ratio}")
    }
}

#[test]
fn free_cylinder() {
    let m = named("steel").unwrap();
    let (r, h) = (0.05, 0.002);
    let n = 32u32;
    let mut sheet = Shell {
        points: vec![],
        quads: vec![],
        thickness: h,
    };
    for j in 0..=10 {
        for i in 0..n {
            let angle = TAU * i as f64 / n as f64;
            sheet
                .points
                .push([r * angle.cos(), r * angle.sin(), j as f64 * 0.02]);
            if j < 10 {
                let a = j * n + i;
                let b = j * n + (i + 1) % n;
                sheet.quads.push([a, b, b + n, a + n]);
            }
        }
    }
    let result = sheet
        .solve(
            &m,
            &Options {
                count: 6,
                ..Default::default()
            },
        )
        .unwrap();
    let d = m.young * h.powi(3) / (12. * (1. - m.poisson.powi(2)));
    let ray = |q: f64| {
        (d / (m.density * h * r.powi(4)) * q * q * (q * q - 1.).powi(2) / (q * q + 1.)).sqrt() / TAU
    };
    assert!((result.modes[0].hz / ray(2.) - 1.).abs() < 0.015);
    assert!(
        result
            .modes
            .iter()
            .any(|m| (m.hz / ray(3.) - 1.).abs() < 0.02)
    );
}

#[test]
fn meshing_preserves_mass_and_edges() {
    let sheet = Shell::from_triangles(
        &[
            0., 0., 0., 0.3, 0., 0., 0.3, 0.3, 0., 0., 0., 0., 0.3, 0.3, 0., 0., 0.3, 0.,
        ],
        0.003,
        0.02,
        1000,
    )
    .unwrap();
    assert_eq!(sheet.quads.len(), 225);
    assert_eq!(sheet.points.len(), 256);
    let result = sheet
        .solve(
            &named("aluminium").unwrap(),
            &Options {
                count: 5,
                ..Default::default()
            },
        )
        .unwrap();
    assert!((result.mass - 0.729).abs() < 1e-6);
}

#[test]
fn prepared_shells_are_connected() {
    for r in soundlab_physics::studio::library()
        .into_iter()
        .filter(|r| r.wall_mm > 0.)
    {
        let mut tris = r.mesh().unwrap();
        for v in &mut tris {
            *v *= r.size_mm / 1000.
        }
        let sheet = Shell::from_triangles(&tris, r.wall_mm / 1000., r.size_mm / 16000., 1400)
            .unwrap_or_else(|err| panic!("{}: {err}", r.name));
        assert!(sheet.quads.len() <= 1400);
    }
}

#[test]
fn crease_changes_stiffness_without_adding_mass() {
    let m = named("cardboard").unwrap();
    let shell = Shell::from_triangles(
        &[
            0., 0., 0., 0.1, 0., 0., 0.1, 0.1, 0., 0., 0., 0., 0.1, 0.1, 0., 0., 0.1, 0., 0., 0.,
            0., 0., 0., 0.1, 0.1, 0., 0.1, 0., 0., 0., 0.1, 0., 0.1, 0.1, 0., 0.,
        ],
        0.003,
        0.02,
        200,
    )
    .unwrap();
    let solve = |k| {
        shell
            .solve_folded(
                &m,
                &Options {
                    count: 4,
                    ..Default::default()
                },
                k,
            )
            .unwrap()
    };
    let soft = solve(1.);
    let hard = solve(10.);
    let weld = solve(0.);
    assert_eq!(soft.mass, weld.mass);
    assert!(soft.unknowns > weld.unknowns);
    assert_eq!(soft.modes[0].shape.len(), 3 * shell.points.len());
    let [a, b, c] = [soft, hard, weld].map(|s| s.modes[0].hz);
    eprintln!("First modes: {a} {b} {c}");
    assert!(a < b && b < c);
    assert!((b / a - 10f64.sqrt()).abs() < 0.6);
}

fn square(a: f64, h: f64) -> Shell {
    let n = 16u32;
    let mut sheet = Shell {
        points: vec![],
        quads: vec![],
        thickness: h,
    };
    for j in 0..=n {
        for i in 0..=n {
            sheet
                .points
                .push([i as f64 * a / n as f64, j as f64 * a / n as f64, 0.]);
            if i < n && j < n {
                let k = j * (n + 1) + i;
                sheet.quads.push([k, k + 1, k + n + 2, k + n + 1])
            }
        }
    }
    sheet
}

#[test]
fn bonded_faces_match_laminated_plate() {
    let (a, h, inner) = (0.3_f64, 0.003_f64, 0.002_f64);
    let sheet = square(a, h);
    let opts = Options {
        count: 3,
        ..Default::default()
    };
    let mut core = named("aluminium").unwrap();
    let mut skin = named("steel").unwrap();
    core.poisson = 0.3;
    skin.poisson = 0.3;
    core.loss = 0.02;
    skin.loss = 0.001;
    let (result, loss) = sheet
        .solve_faced(&core, &opts, 0., Some((skin, (h - inner) / 2.)))
        .unwrap();
    let mass_area = core.density * inner + skin.density * (h - inner);
    assert!((result.mass - mass_area * a * a).abs() < 1e-9);
    let d_core = core.young * inner.powi(3);
    let d_skin = skin.young * (h.powi(3) - inner.powi(3));
    let d = (d_core + d_skin) / (12. * (1. - 0.3_f64.powi(2)));
    let theory = 13.47 * (d / mass_area).sqrt() / (TAU * a * a);
    let expected_loss = (core.loss * d_core + skin.loss * d_skin) / (d_core + d_skin);
    assert!((result.modes[0].hz / theory - 1.).abs() < 0.02);
    assert!(
        (loss[0] / expected_loss - 1.).abs() < 0.03,
        "{} vs {expected_loss}",
        loss[0]
    );
    assert!(
        sheet
            .solve_faced(&core, &opts, 0., Some((skin, h / 2.)))
            .is_err()
    );
}
