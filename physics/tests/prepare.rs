use soundlab_physics::studio::{Recipe, library};

fn mesh(source: &str) -> Recipe {
    Recipe {
        obj: source.into(),
        ..library().remove(0)
    }
}
const SQUARE: &str = "v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3\nf 1 4 3\n";
#[test]
fn fixes_reversed_face_preserves_boundaries_and_material() {
    let mut recipe = mesh(&format!("{SQUARE}f 3 2 1\nf 1 1 3\n"));
    let report = recipe.check_mesh().unwrap();
    assert_eq!(
        (
            report.duplicates,
            report.degenerate,
            report.conflicts,
            report.reversed
        ),
        (1, 1, 1, 1)
    );
    assert_eq!(report.boundaries, 4);
    assert_eq!(report.segments.len(), 5);
    recipe.obj = report.cleaned.unwrap();
    let after = recipe.check_mesh().unwrap();
    assert!(after.cleaned.is_none());
    assert_eq!(
        (after.triangles, after.boundaries, after.conflicts),
        (2, 4, 0)
    );
}
#[test]
fn never_guesses_nonmanifold_or_changes_scale() {
    for extra in ["v 1 1 1\nf 1 3 5\n", "v 10 0 0\nf 5 5 5\n"] {
        let report = mesh(&format!("{SQUARE}{extra}")).check_mesh().unwrap();
        assert!(report.blocked.is_some());
        assert!(report.cleaned.is_none());
    }
}
#[test]
fn preserves_opposing_orientation_of_nested_shells() {
    let points = "v 0 0 0\nv 5 0 0\nv 0 5 0\nv 0 0 5\nv 1 1 1\nv 2 1 1\nv 1 2 1\nv 1 1 2\n";
    let outer = "f 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n";
    let inner = "f 5 6 7\nf 5 8 6\nf 5 7 8\nf 6 8 7\n";
    let expected = mesh(&format!("{points}{outer}{inner}")).mesh().unwrap();
    let mut r = mesh(&format!("{points}{outer}{inner}").replace("f 5 6 7", "f 5 7 6"));
    let report = r.check_mesh().unwrap();
    assert_eq!(
        (report.pieces, report.reversed, report.boundaries),
        (2, 1, 0)
    );
    r.obj = report.cleaned.unwrap();
    assert!(
        expected
            .iter()
            .zip(r.mesh().unwrap())
            .all(|(a, b)| (a - b).abs() < 1e-12)
    );
}
