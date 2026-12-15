//! A shape as a grid of small cubes, each with how full it is.
use crate::surface::Surface;
use rayon::prelude::*;

/// How a surface becomes a solid.
#[derive(Clone, Copy, Debug)]
pub enum Fill {
    /// Everything the surface wraps around (winding number above one half). Copes with holes, overlaps
    /// and pieces that do not quite meet.
    Enclosed,
    /// The surface itself given this wall thickness (m): for sheets with no thickness of their own.
    Thickened(f64),
}

/// Cubes of side `h`; `cells` holds integer (i, j, k) per cube, `fill` how much of each is inside (0…1).
#[derive(Clone, Debug)]
pub struct Voxels {
    pub h: f64,
    pub origin: [f64; 3],
    pub dims: [usize; 3],
    pub cells: Vec<[usize; 3]>,
    pub fill: Vec<f64>,
    /// Fraction of all sampled material excluded by the connectivity and fill filters.
    pub discarded_fraction: f64,
}

impl Voxels {
    /// A solid rectangular block, for testing.
    pub fn block(nx: usize, ny: usize, nz: usize, h: f64) -> Voxels {
        let mut cells = Vec::with_capacity(nx * ny * nz);
        for k in 0..nz {
            for j in 0..ny {
                for i in 0..nx {
                    cells.push([i, j, k]);
                }
            }
        }
        let n = cells.len();
        Voxels {
            h,
            origin: [0.0; 3],
            dims: [nx, ny, nz],
            cells,
            fill: vec![1.0; n],
            discarded_fraction: 0.,
        }
    }

    pub fn volume(&self) -> f64 {
        self.fill.iter().sum::<f64>() * self.h.powi(3)
    }

    /// Fill from a closed triangle surface (9 numbers per triangle). Each cube is sampled at sub³ points;
    /// a point is inside if a vertical line from it crosses the surface an odd number of times. Keeps the
    /// largest face-connected piece. (Port of the JavaScript prototype; to be replaced by winding numbers.)
    pub fn from_closed_surface(tris: &[f64], h: f64, sub: usize, min_fill: f64) -> Voxels {
        let mut lo = [f64::INFINITY; 3];
        let mut hi = [f64::NEG_INFINITY; 3];
        for (i, &v) in tris.iter().enumerate() {
            lo[i % 3] = lo[i % 3].min(v);
            hi[i % 3] = hi[i % 3].max(v);
        }
        let dims: [usize; 3] =
            std::array::from_fn(|k| ((hi[k] - lo[k]) / h - 1e-9).ceil().max(1.0) as usize);
        let [nx, ny, nz] = dims;
        let d = h / sub as f64;
        let (cx, cy) = (nx * sub, ny * sub);
        let mut count = vec![0u32; nx * ny * nz];
        let mut cols: Vec<Vec<usize>> = vec![Vec::new(); cx * cy];
        for t in (0..tris.len()).step_by(9) {
            let xs = [tris[t], tris[t + 3], tris[t + 6]];
            let ys = [tris[t + 1], tris[t + 4], tris[t + 7]];
            let min = |a: [f64; 3]| a[0].min(a[1]).min(a[2]);
            let max = |a: [f64; 3]| a[0].max(a[1]).max(a[2]);
            let i0 = ((min(xs) - lo[0]) / d - 0.5).floor().max(0.0) as usize;
            let i1 = (((max(xs) - lo[0]) / d - 0.5).ceil() as isize).min(cx as isize - 1);
            let j0 = ((min(ys) - lo[1]) / d - 0.5).floor().max(0.0) as usize;
            let j1 = (((max(ys) - lo[1]) / d - 0.5).ceil() as isize).min(cy as isize - 1);
            if i1 < 0 || j1 < 0 {
                continue;
            }
            for j in j0..=j1 as usize {
                for i in i0..=i1 as usize {
                    cols[j * cx + i].push(t);
                }
            }
        }
        let mut zs = Vec::new();
        for j in 0..cy {
            for i in 0..cx {
                let list = &cols[j * cx + i];
                if list.is_empty() {
                    continue;
                }
                let x = lo[0] + (i as f64 + 0.5) * d + 1.37e-7;
                let y = lo[1] + (j as f64 + 0.5) * d + 2.11e-7;
                zs.clear();
                for &t in list {
                    let (ax, ay, bx, by, qx, qy) = (
                        tris[t] - x,
                        tris[t + 1] - y,
                        tris[t + 3] - x,
                        tris[t + 4] - y,
                        tris[t + 6] - x,
                        tris[t + 7] - y,
                    );
                    let w0 = bx * qy - by * qx;
                    let w1 = qx * ay - qy * ax;
                    let w2 = ax * by - ay * bx;
                    if !((w0 > 0.0 && w1 > 0.0 && w2 > 0.0) || (w0 < 0.0 && w1 < 0.0 && w2 < 0.0)) {
                        continue;
                    }
                    zs.push(
                        (w0 * tris[t + 2] + w1 * tris[t + 5] + w2 * tris[t + 8]) / (w0 + w1 + w2),
                    );
                }
                zs.sort_by(f64::total_cmp);
                for s in (0..zs.len().saturating_sub(1)).step_by(2) {
                    let k0 = ((zs[s] - lo[2]) / d - 0.5).ceil().max(0.0) as usize;
                    let k1 = ((zs[s + 1] - lo[2]) / d - 0.5).floor();
                    if k1 < 0.0 {
                        continue;
                    }
                    for k in k0..=(k1 as usize).min(nz * sub - 1) {
                        count[((k / sub) * ny + j / sub) * nx + i / sub] += 1;
                    }
                }
            }
        }
        let full = (sub * sub * sub) as f64;
        Self::largest_piece(
            h,
            lo,
            dims,
            &count.iter().map(|&c| c as f64 / full).collect::<Vec<_>>(),
            min_fill,
        )
    }

    /// Fill from any triangle surface (9 numbers per triangle), sampling each cube at sub³ points.
    /// Cubes far from the surface are decided from their centre alone. Keeps the largest piece.
    pub fn from_surface(tris: &[f64], h: f64, sub: usize, how: Fill, min_fill: f64) -> Voxels {
        let surf = Surface::new(tris);
        let pad = match how {
            Fill::Enclosed => 0.0,
            Fill::Thickened(t) => t / 2.0,
        };
        let mut lo = [f64::INFINITY; 3];
        let mut hi = [f64::NEG_INFINITY; 3];
        for (i, &v) in tris.iter().enumerate() {
            lo[i % 3] = lo[i % 3].min(v - pad);
            hi[i % 3] = hi[i % 3].max(v + pad);
        }
        let dims: [usize; 3] =
            std::array::from_fn(|k| ((hi[k] - lo[k]) / h - 1e-9).ceil().max(1.0) as usize);
        let [nx, ny, _] = dims;
        let total = dims[0] * dims[1] * dims[2];
        let d = h / sub as f64;
        let near = h * 3f64.sqrt() / 2.0 + pad;
        let inside = |p: [f64; 3]| match how {
            Fill::Enclosed => surf.winding(p).abs() > 0.5,
            Fill::Thickened(t) => surf.distance(p) <= t / 2.0,
        };
        let fill: Vec<f64> = (0..total)
            .into_par_iter()
            .map(|c| {
                let (i, j, k) = (c % nx, (c / nx) % ny, c / (nx * ny));
                let centre = [
                    lo[0] + (i as f64 + 0.5) * h,
                    lo[1] + (j as f64 + 0.5) * h,
                    lo[2] + (k as f64 + 0.5) * h,
                ];
                if surf.distance(centre) > near {
                    return if matches!(how, Fill::Enclosed) && inside(centre) {
                        1.0
                    } else {
                        0.0
                    };
                }
                let mut n = 0;
                for a in 0..sub {
                    for b in 0..sub {
                        for e in 0..sub {
                            let p = [
                                lo[0] + i as f64 * h + (a as f64 + 0.5) * d,
                                lo[1] + j as f64 * h + (b as f64 + 0.5) * d,
                                lo[2] + k as f64 * h + (e as f64 + 0.5) * d,
                            ];
                            if inside(p) {
                                n += 1;
                            }
                        }
                    }
                }
                n as f64 / (sub * sub * sub) as f64
            })
            .collect();
        Self::largest_piece(h, lo, dims, &fill, min_fill)
    }

    /// Keep the largest face-connected set of cells whose fill is at least `min_fill`.
    pub fn largest_piece(
        h: f64,
        origin: [f64; 3],
        dims: [usize; 3],
        fill: &[f64],
        min_fill: f64,
    ) -> Voxels {
        let [nx, ny, nz] = dims;
        let mut label = vec![0u32; fill.len()];
        let (mut best, mut best_size, mut next) = (0u32, 0usize, 0u32);
        let mut q = Vec::new();
        for s in 0..fill.len() {
            if fill[s] < min_fill || label[s] != 0 {
                continue;
            }
            next += 1;
            q.clear();
            q.push(s);
            label[s] = next;
            let mut a = 0;
            while a < q.len() {
                let c = q[a];
                a += 1;
                let (i, j, k) = (c % nx, (c / nx) % ny, c / (nx * ny));
                let mut visit = |ii: isize, jj: isize, kk: isize| {
                    if ii < 0
                        || jj < 0
                        || kk < 0
                        || ii >= nx as isize
                        || jj >= ny as isize
                        || kk >= nz as isize
                    {
                        return;
                    }
                    let n = (kk as usize * ny + jj as usize) * nx + ii as usize;
                    if fill[n] >= min_fill && label[n] == 0 {
                        label[n] = next;
                        q.push(n);
                    }
                };
                let (i, j, k) = (i as isize, j as isize, k as isize);
                visit(i + 1, j, k);
                visit(i - 1, j, k);
                visit(i, j + 1, k);
                visit(i, j - 1, k);
                visit(i, j, k + 1);
                visit(i, j, k - 1);
            }
            if q.len() > best_size {
                best_size = q.len();
                best = next;
            }
        }
        let mut cells = Vec::new();
        let mut f = Vec::new();
        for s in 0..fill.len() {
            if label[s] == best && best != 0 {
                cells.push([s % nx, (s / nx) % ny, s / (nx * ny)]);
                f.push(fill[s]);
            }
        }
        Voxels {
            h,
            origin,
            dims,
            cells,
            discarded_fraction: 1.
                - f.iter().sum::<f64>() / fill.iter().sum::<f64>().max(f64::MIN_POSITIVE),
            fill: f,
        }
    }
}
