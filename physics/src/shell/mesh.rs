//! Convert a triangulated mid-surface into conforming quadrilaterals.
//! Recover consecutive planar fan pairs when possible. If any triangles
//! remain, split every polygon around its centroid to avoid hanging nodes.
use super::Shell;
use std::{array::from_fn, collections::HashMap};
type Point = [f64; 3];
fn mix(a: Point, b: Point, t: f64) -> Point {
    from_fn(|k| a[k] * (1. - t) + b[k] * t)
}
fn length(a: Point, b: Point) -> f64 {
    (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f64>().sqrt()
}
fn normal(a: Point, b: Point, c: Point) -> Point {
    from_fn(|i| {
        let j = (i + 1) % 3;
        let k = (i + 2) % 3;
        (b[j] - a[j]) * (c[k] - a[k]) - (b[k] - a[k]) * (c[j] - a[j])
    })
}
fn align(a: Point, b: Point) -> bool {
    let dot = (0..3).map(|k| a[k] * b[k]).sum::<f64>();
    dot > 0.999999 * length(a, [0.; 3]) * length(b, [0.; 3])
}
#[derive(Default)]
struct Vertices {
    ids: HashMap<[i64; 3], u32>,
    points: Vec<Point>,
}
impl Vertices {
    fn insert(&mut self, p: Point) -> u32 {
        let key = p.map(|v| (v * 1e9).round() as i64);
        *self.ids.entry(key).or_insert_with(|| {
            self.points.push(p);
            self.points.len() as u32 - 1
        })
    }
}

fn root(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i {
        parent[i] = parent[parent[i]];
        i = parent[i];
    }
    i
}
fn merge(parent: &mut [usize], a: usize, b: usize) {
    let a = root(parent, a);
    let b = root(parent, b);
    parent[a] = b;
}

impl Shell {
    pub fn from_triangles(tris: &[f64], h: f64, target: f64, limit: usize) -> Result<Self, String> {
        if tris.is_empty() || !tris.len().is_multiple_of(9) || tris.len() / 9 > limit * 3 {
            return Err(format!(
                "Use a simpler mid-surface for shell mode (up to {limit} facets)"
            ));
        }
        let mut vertices = Vertices::default();
        let mut triangles = Vec::new();
        for row in tris.chunks_exact(9) {
            let p: [Point; 3] = from_fn(|i| from_fn(|k| row[3 * i + k]));
            if length(normal(p[0], p[1], p[2]), [0.; 3]) < 1e-16 {
                continue;
            }
            triangles.push(p.map(|v| vertices.insert(v)));
        }
        let mut polys = Vec::new();
        let mut it = triangles.into_iter().peekable();
        let points = &vertices.points;
        while let Some([a, b, c]) = it.next() {
            let mut poly = vec![a, b, c];
            if let Some(&[u, v, d]) = it.peek()
                && u == a
                && v == c
                && d != b
            {
                let [p, q, r, s] = [a, b, c, d].map(|x| points[x as usize]);
                let n = normal(p, q, r);
                if align(n, normal(p, r, s))
                    && align(n, normal(q, r, s))
                    && align(n, normal(s, p, q))
                {
                    poly.push(d);
                    it.next();
                }
            }
            polys.push(poly);
        }
        let split = polys.iter().any(|p| p.len() != 4);
        let mut quads = vec![];
        for poly in polys {
            if !split {
                quads.push([poly[0], poly[1], poly[2], poly[3]]);
                continue;
            }
            let n = poly.len();
            let centre = from_fn(|k| {
                poly.iter()
                    .map(|&i| vertices.points[i as usize][k])
                    .sum::<f64>()
                    / n as f64
            });
            let c = vertices.insert(centre);
            let mut edges = vec![];
            for i in 0..n {
                let a = vertices.points[poly[i] as usize];
                let b = vertices.points[poly[(i + 1) % n] as usize];
                edges.push(vertices.insert(mix(a, b, 0.5)));
            }
            for i in 0..n {
                quads.push([poly[i], edges[i], c, edges[(i + n - 1) % n]])
            }
        }
        if quads.is_empty() || quads.len() > limit {
            return Err("Use a non-empty, simpler shell mesh".into());
        }
        // Opposite edges and shared edges must use equal subdivision counts.
        let mut parent: Vec<_> = (0..2 * quads.len()).collect();
        let mut connected: Vec<_> = (0..quads.len()).collect();
        let mut edges = HashMap::new();
        let mut widths = vec![0f64; parent.len()];
        for (i, face) in quads.iter().enumerate() {
            for j in 0..4 {
                let (a, b) = (face[j], face[(j + 1) % 4]);
                let group = i * 2 + j % 2;
                let edge = edges.entry((a.min(b), a.max(b))).or_insert((group, 0));
                edge.1 += 1;
                if edge.1 > 2 {
                    return Err("Non-manifold shell edge. Use a single mid-surface.".into());
                }
                merge(&mut parent, group, edge.0);
                merge(&mut connected, i, edge.0 / 2);
                widths[group] = widths[group].max(length(
                    vertices.points[a as usize],
                    vertices.points[b as usize],
                ));
            }
        }
        let first = root(&mut connected, 0);
        if (1..connected.len()).any(|i| root(&mut connected, i) != first) {
            return Err("Shell mode needs one edge-connected mid-surface".into());
        }
        for i in 0..widths.len() {
            let group = root(&mut parent, i);
            widths[group] = widths[group].max(widths[i]);
        }
        let mut pitch = target;
        if !pitch.is_finite() || pitch <= 0. {
            return Err("Shell pitch must be positive".into());
        }
        let divisions = loop {
            let div: Vec<_> = (0..parent.len())
                .map(|i| {
                    (widths[root(&mut parent, i)] / pitch)
                        .ceil()
                        .clamp(1., 128.) as usize
                })
                .collect();
            if div.chunks_exact(2).map(|p| p[0] * p[1]).sum::<usize>() <= limit {
                break div;
            }
            pitch *= 1.2;
        };
        let mut out = Vertices::default();
        let mut faces = vec![];
        for (face, div) in quads.iter().zip(divisions.chunks_exact(2)) {
            let (nx, ny) = (div[0], div[1]);
            let [a, b, c, d] = face.map(|i| vertices.points[i as usize]);
            let mut ids = vec![];
            for y in 0..=ny {
                let t = y as f64 / ny as f64;
                for x in 0..=nx {
                    let p = mix(mix(a, d, t), mix(b, c, t), x as f64 / nx as f64);
                    ids.push(out.insert(p));
                    if x > 0 && y > 0 {
                        let i = ids.len() - 1;
                        faces.push([ids[i - nx - 2], ids[i - nx - 1], ids[i], ids[i - 1]])
                    }
                }
            }
        }
        Ok(Self {
            points: out.points,
            quads: faces,
            thickness: h,
        })
    }
}
