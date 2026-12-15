//! Divide nodal rotations at sharp edges while keeping translations continuous.
//! Each crease stores k L |theta_a - theta_b|² / 2 with trapezoidal quadrature.
use super::Shell;
use std::collections::BTreeMap;

pub(super) struct Layout {
    pub rotations: Vec<[usize; 4]>,
    pub springs: Vec<(usize, usize, f64)>,
    pub size: usize,
}
fn root(parents: &mut [usize], mut v: usize) -> usize {
    while v != parents[v] {
        parents[v] = parents[parents[v]];
        v = parents[v]
    }
    v
}
fn normal(s: &Shell, face: [u32; 4]) -> [f64; 3] {
    let [a, b, c, d] = face.map(|i| s.points[i as usize]);
    let diff = |a: [f64; 3], b: [f64; 3]| [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let u = diff(c, a);
    let v = diff(d, b);
    let n: [f64; 3] = std::array::from_fn(|i| {
        let j = (i + 1) % 3;
        let k = (i + 2) % 3;
        u[j] * v[k] - u[k] * v[j]
    });
    let len = n.iter().map(|x| x * x).sum::<f64>().sqrt();
    n.map(|x| x / len)
}
impl Layout {
    pub fn new(s: &Shell, k: f64) -> Result<Self, String> {
        let mut size = s.points.len() * 6;
        let mut rotations = s
            .quads
            .iter()
            .map(|q| q.map(|i| 6 * i as usize + 3))
            .collect::<Vec<_>>();
        if k == 0. {
            return Ok(Self {
                rotations,
                size,
                springs: vec![],
            });
        }
        if !(0.0001..=100000.).contains(&k) {
            return Err("Crease stiffness must be 0.0001–100000 N or zero for welded".into());
        }
        let mut parents = (0..s.quads.len() * 4).collect::<Vec<_>>();
        let mut edges = BTreeMap::<(u32, u32), Vec<[usize; 2]>>::new();
        for (face, q) in s.quads.iter().enumerate() {
            for i in 0..4 {
                let j = (i + 1) % 4;
                let (a, b) = if q[i] < q[j] { (i, j) } else { (j, i) };
                edges
                    .entry((q[a], q[b]))
                    .or_default()
                    .push([4 * face + a, 4 * face + b]);
            }
        }
        let mut pairs = vec![];
        for ((a, b), uses) in edges {
            if uses.len() > 2 {
                return Err("Cannot fold a nonmanifold edge".into());
            }
            let [left, right] = uses.as_slice() else {
                continue;
            };
            let n = normal(s, s.quads[left[0] / 4]);
            let m = normal(s, s.quads[right[0] / 4]);
            let cosine = (0..3).map(|i| n[i] * m[i]).sum::<f64>().abs();
            let length = (0..3)
                .map(|i| (s.points[a as usize][i] - s.points[b as usize][i]).powi(2))
                .sum::<f64>()
                .sqrt();
            for (&x, &y) in left.iter().zip(right) {
                if cosine > std::f64::consts::FRAC_1_SQRT_2 {
                    let rx = root(&mut parents, x);
                    let ry = root(&mut parents, y);
                    parents[rx] = ry;
                } else {
                    pairs.push((x, y, 0.5 * k * length))
                }
            }
        }
        let mut used = vec![false; s.points.len()];
        let mut group = BTreeMap::new();
        for (face, q) in s.quads.iter().enumerate() {
            for (i, &v) in q.iter().enumerate() {
                let key = root(&mut parents, face * 4 + i);
                let node = v as usize;
                rotations[face][i] = *group.entry(key).or_insert_with(|| {
                    if used[node] {
                        size += 3;
                        size - 3
                    } else {
                        used[node] = true;
                        node * 6 + 3
                    }
                });
            }
        }
        let index = |i: usize| rotations[i / 4][i % 4];
        let springs = pairs
            .into_iter()
            .map(|(x, y, k)| (index(x), index(y), k))
            .filter(|(a, b, _)| a != b)
            .collect();
        Ok(Self {
            rotations,
            size,
            springs,
        })
    }
}
