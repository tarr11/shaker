//! Inspect the source before voxelization. Only an explicit user action can
//! replace the source mesh. No filling holes or guessing which shells are voids.
use super::*;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt::Write;

#[derive(Default, Serialize)]
pub struct Check {
    pub triangles: usize,
    pub degenerate: usize,
    pub duplicates: usize,
    pub boundaries: usize,
    pub conflicts: usize,
    pub junctions: usize,
    pub pieces: usize,
    pub reversed: usize,
    pub segments: Vec<[f64; 6]>,
    pub blocked: Option<String>,
    pub cleaned: Option<String>,
}

impl Recipe {
    pub fn check_mesh(&self) -> Result<Check, String> {
        let tris = self.mesh()?;
        let mut report = Check {
            triangles: tris.len() / 9,
            ..Check::default()
        };
        // Quantize only for joining matching positions at UV seams.
        let mut ids = HashMap::new();
        let mut vertices = Vec::<[f64; 3]>::new();
        let mut faces = vec![];
        let mut areas = vec![];
        let mut unique = HashSet::new();
        let mut edges = BTreeMap::<(usize, usize), Vec<(usize, bool)>>::new();
        for t in tris.chunks_exact(9) {
            let face: [usize; 3] = std::array::from_fn(|k| {
                let p = [t[k * 3], t[k * 3 + 1], t[k * 3 + 2]];
                *ids.entry(p.map(|x| (x * 1e8).round() as i64))
                    .or_insert_with(|| {
                        vertices.push(p);
                        vertices.len() - 1
                    })
            });
            let [a, b, c] = face;
            let delta = |i: usize, j: usize| vertices[i][j] - vertices[a][j];
            let area = (0..3)
                .map(|j| {
                    let k = (j + 1) % 3;
                    (delta(b, j) * delta(c, k) - delta(c, j) * delta(b, k)).powi(2)
                })
                .sum::<f64>()
                .sqrt();
            if area < 1e-16 {
                report.degenerate += 1;
                continue;
            }
            let mut key = face;
            key.sort_unstable();
            if !unique.insert(key) {
                report.duplicates += 1;
                continue;
            }
            for (i, j) in [(a, b), (b, c), (c, a)] {
                edges
                    .entry((i.min(j), i.max(j)))
                    .or_default()
                    .push((faces.len(), i < j));
            }
            faces.push(face);
            areas.push(area);
        }
        let mut adjacent = vec![Vec::new(); faces.len()];
        for ((a, b), pair) in edges {
            match pair.as_slice() {
                [_] => report.boundaries += 1,
                &[(i, x), (j, y)] => {
                    adjacent[i].push((j, x == y));
                    adjacent[j].push((i, x == y));
                    if x != y {
                        continue;
                    }
                    report.conflicts += 1;
                }
                _ => report.junctions += 1,
            }
            if report.segments.len() < 5000 {
                let [x, y, z] = vertices[a];
                let [u, v, w] = vertices[b];
                report.segments.push([x, y, z, u, v, w]);
            }
        }
        if faces.is_empty() || report.junctions > 0 {
            report.blocked = Some(
                if faces.is_empty() {
                    "No usable triangles."
                } else {
                    "Separate faces sharing a nonmanifold edge first."
                }
                .into(),
            );
            return Ok(report);
        }
        let mut flips = vec![None; faces.len()];
        for start in 0..faces.len() {
            if flips[start].is_some() {
                continue;
            }
            report.pieces += 1;
            let mut piece = vec![start];
            flips[start] = Some(false);
            let mut next = 0;
            let mut balance = 0.;
            while next < piece.len() {
                let f = piece[next];
                next += 1;
                let flip = flips[f].unwrap();
                balance += if flip { -areas[f] } else { areas[f] };
                for &(g, conflict) in &adjacent[f] {
                    let expected = flip ^ conflict;
                    match flips[g] {
                        None => {
                            flips[g] = Some(expected);
                            piece.push(g)
                        }
                        Some(current) if current != expected => {
                            report.blocked =
                                Some("Surface has contradictory orientation constraints.".into());
                            return Ok(report);
                        }
                        _ => {}
                    }
                }
            }
            // Keep the majority orientation by surface area on each part.
            // Forcing outward normals would fill nested cavities.
            for f in piece {
                if flips[f].unwrap() ^ (balance < 0.) {
                    faces[f].swap(1, 2);
                    report.reversed += 1;
                }
            }
        }
        if report.reversed + report.duplicates + report.degenerate > 0 {
            let mut source = String::new();
            for &[x, y, z] in &vertices {
                writeln!(source, "v {x} {y} {z}").unwrap();
            }
            for &[a, b, c] in &faces {
                writeln!(source, "f {} {} {}", a + 1, b + 1, c + 1).unwrap();
            }
            let mut candidate = self.clone();
            candidate.obj = source;
            candidate.proportions = None;
            candidate.mesh()?;
            // A stray point may define the scale and contact coordinates.
            // Refuse to silently move or resize the remaining surface.
            let mut bounds = [[f64::INFINITY; 3], [f64::NEG_INFINITY; 3]];
            for (i, &x) in faces
                .iter()
                .flatten()
                .flat_map(|&v| &vertices[v])
                .enumerate()
            {
                bounds[0][i % 3] = bounds[0][i % 3].min(x);
                bounds[1][i % 3] = bounds[1][i % 3].max(x);
            }
            if tris
                .iter()
                .enumerate()
                .any(|(i, &x)| x < bounds[0][i % 3] - 1e-7 || x > bounds[1][i % 3] + 1e-7)
            {
                report.blocked =
                    Some("Removing stray faces would change the object bounds.".into());
            } else if serde_json::to_vec(&candidate).unwrap().len() > 16 * 1024 * 1024 {
                report.blocked = Some("Cleaned recipe exceeds 16 MiB.".into());
            } else {
                report.cleaned = Some(candidate.obj);
            }
        }
        Ok(report)
    }
}
