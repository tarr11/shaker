use super::*;
use std::collections::HashMap;

/// Count topological defects after welding positions. OBJ and USD meshes often
/// duplicate vertex IDs along texture seams. Ignore zero-area triangles at
/// lathe poles, which have no geometric effect.
pub(super) fn warnings(r: &Recipe, tris: &[f64], vox: &Voxels) -> Vec<String> {
    let mut edges = HashMap::new();
    for tri in tris.chunks_exact(9) {
        let p: [[_; 3]; 3] =
            std::array::from_fn(|k| std::array::from_fn(|j| (tri[k * 3 + j] * 1e8).round() as i64));
        let [a, b, c] = p;
        if a == b || b == c || c == a {
            continue;
        }
        for (v, w) in [(a, b), (b, c), (c, a)] {
            let entry = edges.entry((v.min(w), v.max(w))).or_insert((0, 0));
            entry.0 += 1;
            entry.1 += if v < w { 1 } else { -1 }
        }
    }
    let mut issues = vec![];
    let open = edges.values().filter(|&&(n, _)| n == 1).count();
    let complex = edges.values().filter(|&&(n, _)| n > 2).count();
    let flipped = edges.values().filter(|&&(n, d)| n == 2 && d != 0).count();
    if open > 0 && r.wall_mm == 0. {
        issues.push(format!(
            "{open} open edges. Check the mass or specify a wall."
        ))
    }
    if complex > 0 {
        issues.push(format!(
            "{complex} edges shared by more than two faces. Check for collapsed walls."
        ))
    }
    if flipped > 0 && r.wall_mm == 0. {
        issues.push(format!(
            "{flipped} edges with inconsistent winding. Check face directions."
        ))
    }
    if r.wall_mm > 0. && r.wall_mm < vox.h * 1000. {
        issues.push("Wall is thinner than a grid cell. Pitch may shift with resolution.".into())
    }
    if vox.discarded_fraction > 0.02 {
        issues.push(format!(
            "{:.0}% of sampled volume was disconnected or below the fill threshold.",
            100. * vox.discarded_fraction
        ))
    }
    issues
}
