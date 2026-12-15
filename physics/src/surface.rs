//! Questions about a triangle surface that may be messy (holes, overlaps, unclosed): how much it wraps
//! around a point (generalized winding number) and how far a point is from it.
//!
//! Winding numbers follow Jacobson et al. 2013 with the far-field approximation of Barill et al. 2018:
//! a distant cluster of triangles acts like a single dipole.
use std::f64::consts::PI;

type V = [f64; 3];
fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn norm(a: V) -> f64 {
    dot(a, a).sqrt()
}
fn add_s(a: V, b: V, s: f64) -> V {
    [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]]
}

struct Node {
    lo: V,
    hi: V,
    /// Area-weighted centre and half the sum of cross products (area × normal) of the triangles below.
    centre: V,
    dipole: V,
    radius: f64,
    /// Leaf: range into `order`; inner: children.
    first: usize,
    count: usize,
    left: usize,
    right: usize,
}

pub struct Surface {
    tri: Vec<[V; 3]>,
    order: Vec<usize>,
    nodes: Vec<Node>,
}

const LEAF: usize = 8;
const BETA: f64 = 2.0;

impl Surface {
    /// `tris`: 9 numbers per triangle.
    pub fn new(tris: &[f64]) -> Surface {
        let tri: Vec<[V; 3]> = tris
            .as_chunks::<9>().0.iter()
            .map(|t| [[t[0], t[1], t[2]], [t[3], t[4], t[5]], [t[6], t[7], t[8]]])
            .collect();
        let mut s = Surface {
            order: (0..tri.len()).collect(),
            tri,
            nodes: Vec::new(),
        };
        if !s.tri.is_empty() {
            let n = s.tri.len();
            s.build(0, n);
        }
        s
    }

    fn build(&mut self, first: usize, count: usize) -> usize {
        let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        let (mut centre, mut dipole, mut area) = ([0.0; 3], [0.0; 3], 0.0);
        for &t in &self.order[first..first + count] {
            let [a, b, c] = self.tri[t];
            for p in [a, b, c] {
                for k in 0..3 {
                    lo[k] = lo[k].min(p[k]);
                    hi[k] = hi[k].max(p[k]);
                }
            }
            let n = cross(sub(b, a), sub(c, a));
            let ar = 0.5 * norm(n);
            dipole = add_s(dipole, n, 0.5);
            centre = add_s(
                centre,
                [
                    (a[0] + b[0] + c[0]) / 3.0,
                    (a[1] + b[1] + c[1]) / 3.0,
                    (a[2] + b[2] + c[2]) / 3.0,
                ],
                ar,
            );
            area += ar;
        }
        centre = if area > 0.0 {
            centre.map(|v| v / area)
        } else {
            [
                (lo[0] + hi[0]) / 2.0,
                (lo[1] + hi[1]) / 2.0,
                (lo[2] + hi[2]) / 2.0,
            ]
        };
        let mut radius: f64 = 0.0;
        for &t in &self.order[first..first + count] {
            for p in self.tri[t] {
                radius = radius.max(norm(sub(p, centre)));
            }
        }
        let id = self.nodes.len();
        self.nodes.push(Node {
            lo,
            hi,
            centre,
            dipole,
            radius,
            first,
            count,
            left: 0,
            right: 0,
        });
        if count > LEAF {
            let axis = (0..3)
                .max_by(|&a, &b| (hi[a] - lo[a]).total_cmp(&(hi[b] - lo[b])))
                .unwrap();
            let key = |t: &usize| {
                let [a, b, c] = self.tri[*t];
                a[axis] + b[axis] + c[axis]
            };
            let mut slice = self.order[first..first + count].to_vec();
            let mid = count / 2;
            slice.select_nth_unstable_by(mid, |x, y| key(x).total_cmp(&key(y)));
            self.order[first..first + count].copy_from_slice(&slice);
            let l = self.build(first, mid);
            let r = self.build(first + mid, count - mid);
            self.nodes[id].left = l;
            self.nodes[id].right = r;
        }
        id
    }

    /// How many times the surface wraps around `q`: about 1 inside a closed surface, 0 outside, and in
    /// between near holes.
    pub fn winding(&self, q: V) -> f64 {
        if self.nodes.is_empty() {
            return 0.0;
        }
        let mut total = 0.0;
        let mut stack = vec![0usize];
        while let Some(i) = stack.pop() {
            let nd = &self.nodes[i];
            let d = sub(nd.centre, q);
            let r = norm(d);
            if nd.count > LEAF && r > BETA * nd.radius {
                total += dot(d, nd.dipole) / (r * r * r);
                continue;
            }
            if nd.count <= LEAF {
                for &t in &self.order[nd.first..nd.first + nd.count] {
                    let [a, b, c] = self.tri[t];
                    let (a, b, c) = (sub(a, q), sub(b, q), sub(c, q));
                    let (la, lb, lc) = (norm(a), norm(b), norm(c));
                    let num = dot(a, cross(b, c));
                    let den = la * lb * lc + dot(a, b) * lc + dot(a, c) * lb + dot(b, c) * la;
                    total += 2.0 * num.atan2(den);
                }
            } else {
                stack.push(nd.left);
                stack.push(nd.right);
            }
        }
        total / (4.0 * PI)
    }

    /// Distance from `q` to the nearest point of the surface.
    pub fn distance(&self, q: V) -> f64 {
        let mut best = f64::INFINITY;
        if self.nodes.is_empty() {
            return best;
        }
        let mut stack = vec![0usize];
        while let Some(i) = stack.pop() {
            let nd = &self.nodes[i];
            let mut d2 = 0.0;
            for k in 0..3 {
                let e = (nd.lo[k] - q[k]).max(0.0).max(q[k] - nd.hi[k]);
                d2 += e * e;
            }
            if d2 >= best * best {
                continue;
            }
            if nd.count <= LEAF {
                for &t in &self.order[nd.first..nd.first + nd.count] {
                    best = best.min(norm(sub(q, closest_on_triangle(q, self.tri[t]))));
                }
            } else {
                stack.push(nd.left);
                stack.push(nd.right);
            }
        }
        best
    }
}

/// Closest point on triangle abc to p (Ericson, Real-Time Collision Detection, 5.1.5).
fn closest_on_triangle(p: V, [a, b, c]: [V; 3]) -> V {
    let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
    let (d1, d2) = (dot(ab, ap), dot(ac, ap));
    if d1 <= 0.0 && d2 <= 0.0 {
        return a;
    }
    let bp = sub(p, b);
    let (d3, d4) = (dot(ab, bp), dot(ac, bp));
    if d3 >= 0.0 && d4 <= d3 {
        return b;
    }
    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        return add_s(a, ab, d1 / (d1 - d3));
    }
    let cp = sub(p, c);
    let (d5, d6) = (dot(ab, cp), dot(ac, cp));
    if d6 >= 0.0 && d5 <= d6 {
        return c;
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        return add_s(a, ac, d2 / (d2 - d6));
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0 {
        return add_s(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
    }
    let denom = 1.0 / (va + vb + vc);
    add_s(add_s(a, ab, vb * denom), ac, vc * denom)
}
