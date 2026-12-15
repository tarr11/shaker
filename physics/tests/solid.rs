use soundlab_physics::eigen::Options;
use soundlab_physics::material::Material;
use soundlab_physics::solid::solid_modes;
use soundlab_physics::voxel::Voxels;
use std::f64::consts::PI;

const STEEL: Material = Material {
    young: 200e9,
    poisson: 0.29,
    density: 7850.0,
    loss: 0.002,
    contact_young: 200e9,
    restitution: 0.6,
};

#[test]
fn free_bar_bends_at_beam_theory_pitches() {
    // 10 × 10 × 200 mm steel bar, 2 cubes across.
    let s = solid_modes(
        &Voxels::block(40, 2, 2, 0.005),
        &STEEL,
        &Options {
            count: 6,
            ..Default::default()
        },
    )
    .unwrap();
    assert!((s.mass - 0.157).abs() < 1e-3);
    let theory: Vec<f64> = [4.730f64, 7.853]
        .iter()
        .map(|b| b * b / (2.0 * PI * 0.04) * (STEEL.young * 1e-4 / (12.0 * STEEL.density)).sqrt())
        .collect();
    // Each bending mode comes twice (two directions); a thick bar sits 1–3% below thin-beam theory.
    assert!(
        (s.modes[0].hz / theory[0] - 1.0).abs() < 0.02,
        "{} vs {}",
        s.modes[0].hz,
        theory[0]
    );
    assert!((s.modes[1].hz / s.modes[0].hz - 1.0).abs() < 1e-3);
    assert!(
        (s.modes[2].hz / theory[1] - 1.0).abs() < 0.04,
        "{} vs {}",
        s.modes[2].hz,
        theory[1]
    );
}

#[test]
fn plate_one_cube_thick_bends_correctly() {
    // Free square steel plate 100 × 100 × 5 mm: lowest mode 13.47/(2πa²)·√(D/ρh) for ν = 0.3.
    let s = solid_modes(
        &Voxels::block(20, 20, 1, 0.005),
        &STEEL,
        &Options {
            count: 3,
            ..Default::default()
        },
    )
    .unwrap();
    let d = STEEL.young * 0.005f64.powi(3) / (12.0 * (1.0 - STEEL.poisson.powi(2)));
    let f = 13.47 / (2.0 * PI * 0.01) * (d / (STEEL.density * 0.005)).sqrt();
    assert!(
        (s.modes[0].hz / f - 1.0).abs() < 0.03,
        "{} vs {f}",
        s.modes[0].hz
    );
}

#[test]
fn matches_the_javascript_prototype() {
    // Same bar as the prototype's check: 1 cube across gives 1266 1266 3397 3397 4531 Hz there.
    let s = solid_modes(
        &Voxels::block(20, 1, 1, 0.01),
        &STEEL,
        &Options {
            count: 5,
            ..Default::default()
        },
    )
    .unwrap();
    for (got, want) in s.modes.iter().zip([1266.0, 1266.0, 3397.0, 3397.0, 4531.0]) {
        assert!((got.hz - want).abs() < 1.0, "{} vs {want}", got.hz);
    }
}

#[test]
fn closed_surface_fills_to_the_right_volume() {
    let c = [
        [0.0, 0.0, 0.0],
        [0.03, 0.0, 0.0],
        [0.03, 0.02, 0.0],
        [0.0, 0.02, 0.0],
        [0.0, 0.0, 0.01],
        [0.03, 0.0, 0.01],
        [0.03, 0.02, 0.01],
        [0.0, 0.02, 0.01],
    ];
    let q = [
        [0, 3, 2, 1],
        [4, 5, 6, 7],
        [0, 1, 5, 4],
        [2, 3, 7, 6],
        [1, 2, 6, 5],
        [0, 4, 7, 3],
    ];
    let mut t = Vec::new();
    for [a, b, d, e] in q {
        for tri in [[a, b, d], [a, d, e]] {
            for v in tri {
                t.extend_from_slice(&c[v]);
            }
        }
    }
    let v = Voxels::from_closed_surface(&t, 0.004, 4, 0.1);
    assert!((v.volume() / 6e-6 - 1.0).abs() < 0.08, "{}", v.volume());
}

fn box_triangles(skip_top: bool) -> Vec<f64> {
    let c = [
        [0.0, 0.0, 0.0],
        [0.03, 0.0, 0.0],
        [0.03, 0.02, 0.0],
        [0.0, 0.02, 0.0],
        [0.0, 0.0, 0.01],
        [0.03, 0.0, 0.01],
        [0.03, 0.02, 0.01],
        [0.0, 0.02, 0.01],
    ];
    let q = [
        [0, 3, 2, 1],
        [0, 1, 5, 4],
        [2, 3, 7, 6],
        [1, 2, 6, 5],
        [0, 4, 7, 3],
        [4, 5, 6, 7],
    ];
    let mut t = Vec::new();
    for (n, [a, b, d, e]) in q.into_iter().enumerate() {
        if skip_top && n == 5 {
            continue;
        }
        for tri in [[a, b, d], [a, d, e]] {
            for v in tri {
                t.extend_from_slice(&c[v]);
            }
        }
    }
    t
}

#[test]
fn winding_numbers_fill_closed_and_leaky_surfaces() {
    use soundlab_physics::voxel::Fill;
    let closed = Voxels::from_surface(&box_triangles(false), 0.004, 4, Fill::Enclosed, 0.1);
    assert!(
        (closed.volume() / 6e-6 - 1.0).abs() < 0.08,
        "{}",
        closed.volume()
    );
    // With the top face missing, the parity test would leak; the winding number still sees a box.
    let open = Voxels::from_surface(&box_triangles(true), 0.004, 4, Fill::Enclosed, 0.1);
    assert!(open.volume() > 0.7 * 6e-6, "{}", open.volume());
}

#[test]
fn thickened_sheet_has_the_right_volume() {
    use soundlab_physics::voxel::Fill;
    // A 100 × 100 mm square sheet given a 4 mm wall: 40 cm³ (plus a little at the rounded edges).
    let t = [
        0.0, 0.0, 0.0, 0.1, 0.0, 0.0, 0.1, 0.1, 0.0, 0.0, 0.0, 0.0, 0.1, 0.1, 0.0, 0.0, 0.1, 0.0,
    ];
    let v = Voxels::from_surface(&t, 0.002, 4, Fill::Thickened(0.004), 0.1);
    assert!((v.volume() / 40e-6 - 1.0).abs() < 0.1, "{}", v.volume());
}
