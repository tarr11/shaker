//! Four-node Mindlin shell with MITC4 assumed transverse shear. Same
//! element as src/shell-fem.js, expressed as local strain row products.
use crate::material::Material;
use std::array::from_fn;

type V = [f64; 3];
type Row = [f64; 24];
type Matrix = [[f64; 24]; 24];

fn sub(a: V, b: V) -> V {
    from_fn(|k| a[k] - b[k])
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
fn unit(v: V) -> Result<V, String> {
    let len = dot(v, v).sqrt();
    if !len.is_finite() || len <= 1e-18 {
        return Err("Degenerate shell facet".into());
    }
    Ok(v.map(|x| x / len))
}

struct Shape {
    n: [f64; 4],
    du: [f64; 4],
    dv: [f64; 4],
    dx: [f64; 4],
    dy: [f64; 4],
    j: [f64; 4],
    det: f64,
}
struct Frame {
    x: [f64; 4],
    y: [f64; 4],
    axes: [V; 3],
}
impl Frame {
    fn new(p: [V; 4]) -> Result<Self, String> {
        let n = unit(cross(sub(p[2], p[0]), sub(p[3], p[1])))?;
        let u = from_fn(|k| p[1][k] + p[2][k] - p[0][k] - p[3][k]);
        let e = unit(sub(u, n.map(|v| v * dot(u, n))))?;
        let f = cross(n, e);
        let centre = from_fn(|k| p.iter().map(|pt| pt[k]).sum::<f64>() / 4.);
        Ok(Self {
            x: p.map(|v| dot(sub(v, centre), e)),
            y: p.map(|v| dot(sub(v, centre), f)),
            axes: [e, f, n],
        })
    }
    fn shape(&self, u: f64, v: f64) -> Result<Shape, String> {
        let a = [-1., 1., 1., -1.];
        let b = [-1., -1., 1., 1.];
        let n = from_fn(|i| 0.25 * (1. + a[i] * u) * (1. + b[i] * v));
        let du = from_fn(|i| 0.25 * a[i] * (1. + b[i] * v));
        let dv = from_fn(|i| 0.25 * b[i] * (1. + a[i] * u));
        let mut j = [0.; 4];
        for i in 0..4 {
            j[0] += du[i] * self.x[i];
            j[1] += du[i] * self.y[i];
            j[2] += dv[i] * self.x[i];
            j[3] += dv[i] * self.y[i];
        }
        let det = j[0] * j[3] - j[1] * j[2];
        if det <= 1e-20 {
            return Err("Inverted or collapsed shell facet".into());
        }
        let dx = from_fn(|i| (j[3] * du[i] - j[1] * dv[i]) / det);
        let dy = from_fn(|i| (-j[2] * du[i] + j[0] * dv[i]) / det);
        Ok(Shape {
            n,
            du,
            dv,
            dx,
            dy,
            j,
            det,
        })
    }
    fn tie(&self, u: f64, v: f64, along_u: bool) -> Result<Row, String> {
        let s = self.shape(u, v)?;
        let (deriv, x, y) = if along_u {
            (s.du, s.j[0], s.j[1])
        } else {
            (s.dv, s.j[2], s.j[3])
        };
        let mut row = [0.; 24];
        for i in 0..4 {
            row[6 * i + 2] = deriv[i];
            row[6 * i + 3] = -y * s.n[i];
            row[6 * i + 4] = x * s.n[i];
        }
        Ok(row)
    }
}

fn outer(k: &mut Matrix, x: &Row, y: &Row, weight: f64) {
    for (row, &a) in k.iter_mut().zip(x) {
        if a != 0. {
            for (v, b) in row.iter_mut().zip(y) {
                *v += weight * a * b
            }
        }
    }
}

/// Returns stiffness in world coordinates, and the four translational masses.
/// Node degrees of freedom are x,y,z followed by rotations about those axes.
pub(super) fn matrices(p: [V; 4], h: f64, mat: &Material) -> Result<(Matrix, [f64; 4]), String> {
    let frame = Frame::new(p)?;
    let nu = mat.poisson;
    let g = mat.young / (2. * (1. + nu));
    let membrane = mat.young * h / (1. - nu * nu);
    let bend = membrane * h * h / 12.;
    let shear = 5. / 6. * g * h;
    let mut k = [[0.; 24]; 24];
    let mut mass = [0.; 4];
    let a = frame.tie(0., -1., true)?;
    let c = frame.tie(0., 1., true)?;
    let d = frame.tie(-1., 0., false)?;
    let b = frame.tie(1., 0., false)?;
    let gp = 1. / 3f64.sqrt();
    for u in [-gp, gp] {
        for v in [-gp, gp] {
            let s = frame.shape(u, v)?;
            let w = s.det;
            let [
                mut ex,
                mut ey,
                mut kx,
                mut ky,
                mut twist,
                mut gx,
                mut gy,
                mut drill,
            ] = [[0.; 24]; 8];
            for i in 0..4 {
                ex[6 * i] = s.dx[i];
                ey[6 * i + 1] = s.dy[i];
                kx[6 * i + 4] = s.dx[i];
                ky[6 * i + 3] = -s.dy[i];
                twist[6 * i + 4] = s.dy[i];
                twist[6 * i + 3] = -s.dx[i];
                drill[6 * i + 5] = s.n[i] - 0.25;
                mass[i] += mat.density * h * s.n[i] * w;
            }
            for (x, y, scale) in [(&ex, &ey, membrane), (&kx, &ky, bend)] {
                outer(&mut k, x, x, scale * w);
                outer(&mut k, y, y, scale * w);
                outer(&mut k, x, y, nu * scale * w);
                outer(&mut k, y, x, nu * scale * w);
            }
            outer(&mut k, &twist, &twist, bend * (1. - nu) * 0.5 * w);
            for i in 0..24 {
                let su = 0.5 * ((1. - v) * a[i] + (1. + v) * c[i]);
                let sv = 0.5 * ((1. - u) * d[i] + (1. + u) * b[i]);
                gx[i] = (s.j[3] * su - s.j[1] * sv) / w;
                gy[i] = (-s.j[2] * su + s.j[0] * sv) / w;
            }
            outer(&mut k, &gx, &gx, shear * w);
            outer(&mut k, &gy, &gy, shear * w);
            outer(&mut k, &drill, &drill, 0.1 * g * h * w);
        }
    }
    // One-point membrane shear avoids locking. Tie the independent drilling
    // rotation to material spin so it cannot create free modes.
    let s = frame.shape(0., 0.)?;
    let [mut sh, mut rotation] = [[0.; 24]; 2];
    for i in 0..4 {
        sh[6 * i] = s.dy[i];
        sh[6 * i + 1] = s.dx[i];
        rotation[6 * i + 5] = s.n[i];
        rotation[6 * i + 1] = -0.5 * s.dx[i];
        rotation[6 * i] = 0.5 * s.dy[i];
    }
    outer(&mut k, &sh, &sh, g * h * 4. * s.det);
    outer(&mut k, &rotation, &rotation, 0.1 * g * h * 4. * s.det);
    let mut result = [[0.; 24]; 24];
    let r = frame.axes;
    for i in 0..24 {
        for j in 0..24 {
            for a in 0..3 {
                for b in 0..3 {
                    result[i][j] += r[a][i % 3] * k[i / 3 * 3 + a][j / 3 * 3 + b] * r[b][j % 3];
                }
            }
        }
    }
    Ok((result, mass))
}
