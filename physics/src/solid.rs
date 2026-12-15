//! Vibration modes of a free solid object of any shape, from a grid of small cubes.
//!
//! Each cube is an 8-corner brick with Wilson–Taylor incompatible modes, so walls only one or two
//! cubes thick still bend correctly. A cube the surface passes through counts in proportion to how
//! much of it is filled.
use crate::eigen::{Options, lowest_modes};
use crate::material::Material;
use crate::voxel::Voxels;
use faer::sparse::Triplet;
use rayon::prelude::*;
use std::collections::HashMap;

/// Stiffness of a cube of side `a` (24×24, row-major; corner c = i + 2j + 4k, three displacements each).
pub fn cube_stiffness(a: f64, mat: &Material) -> [f64; 576] {
    let (e, nu) = (mat.young, mat.poisson);
    let la = e * nu / ((1.0 + nu) * (1.0 - 2.0 * nu));
    let mu = e / (2.0 * (1.0 + nu));
    let mut d = [0.0; 36];
    for i in 0..3 {
        for j in 0..3 {
            d[i * 6 + j] = la;
        }
        d[i * 6 + i] = la + 2.0 * mu;
        d[(i + 3) * 6 + i + 3] = mu;
    }
    const N: usize = 33;
    let mut k = vec![0.0; N * N];
    let g = 1.0 / 3f64.sqrt();
    let w = (a / 2.0).powi(3);
    let s = 2.0 / a;
    for gx in [-g, g] {
        for gy in [-g, g] {
            for gz in [-g, g] {
                let mut b = vec![0.0; 6 * N];
                let mut put = |col: usize, dv: [f64; 3]| {
                    b[col] = dv[0];
                    b[N + col + 1] = dv[1];
                    b[2 * N + col + 2] = dv[2];
                    b[3 * N + col] = dv[1];
                    b[3 * N + col + 1] = dv[0];
                    b[4 * N + col + 1] = dv[2];
                    b[4 * N + col + 2] = dv[1];
                    b[5 * N + col] = dv[2];
                    b[5 * N + col + 2] = dv[0];
                };
                for c in 0..8 {
                    let sx = if c & 1 != 0 { 1.0 } else { -1.0 };
                    let sy = if c & 2 != 0 { 1.0 } else { -1.0 };
                    let sz = if c & 4 != 0 { 1.0 } else { -1.0 };
                    put(
                        3 * c,
                        [
                            s * sx * (1.0 + sy * gy) * (1.0 + sz * gz) / 8.0,
                            s * sy * (1.0 + sx * gx) * (1.0 + sz * gz) / 8.0,
                            s * sz * (1.0 + sx * gx) * (1.0 + sy * gy) / 8.0,
                        ],
                    );
                }
                // Bubble modes 1−ξ², 1−η², 1−ζ².
                put(24, [-2.0 * gx * s, 0.0, 0.0]);
                put(27, [0.0, -2.0 * gy * s, 0.0]);
                put(30, [0.0, 0.0, -2.0 * gz * s]);
                let mut db = vec![0.0; 6 * N];
                for i in 0..6 {
                    for kk in 0..6 {
                        let dv = d[i * 6 + kk];
                        if dv != 0.0 {
                            for j in 0..N {
                                db[i * N + j] += dv * b[kk * N + j];
                            }
                        }
                    }
                }
                for i in 0..N {
                    for j in 0..N {
                        let mut t = 0.0;
                        for kk in 0..6 {
                            t += b[kk * N + i] * db[kk * N + j];
                        }
                        k[i * N + j] += w * t;
                    }
                }
            }
        }
    }
    // Eliminate the nine bubble unknowns: K = Kuu − Kua·Kaa⁻¹·Kau.
    let mut kaa = [0.0; 81];
    let mut kau = [0.0; 9 * 24];
    for i in 0..9 {
        for j in 0..9 {
            kaa[i * 9 + j] = k[(24 + i) * N + 24 + j];
        }
        for j in 0..24 {
            kau[i * 24 + j] = k[(24 + i) * N + j];
        }
    }
    for p in 0..9 {
        let dv = kaa[p * 9 + p];
        for j in 0..9 {
            kaa[p * 9 + j] /= dv;
        }
        for j in 0..24 {
            kau[p * 24 + j] /= dv;
        }
        for r in 0..9 {
            if r == p {
                continue;
            }
            let f = kaa[r * 9 + p];
            if f == 0.0 {
                continue;
            }
            for j in 0..9 {
                kaa[r * 9 + j] -= f * kaa[p * 9 + j];
            }
            for j in 0..24 {
                kau[r * 24 + j] -= f * kau[p * 24 + j];
            }
        }
    }
    let mut out = [0.0; 576];
    for i in 0..24 {
        for j in 0..24 {
            let mut t = k[i * N + j];
            for kk in 0..9 {
                t -= k[i * N + 24 + kk] * kau[kk * 24 + j];
            }
            out[i * 24 + j] = t;
        }
    }
    out
}

pub struct SolidMode {
    pub hz: f64,
    /// Displacement (x, y, z) per node, mass-normalised.
    pub shape: Vec<f64>,
}

pub struct Solid {
    pub modes: Vec<SolidMode>,
    /// Corner positions, x y z per node.
    pub nodes: Vec<f64>,
    /// Eight node indices per cube.
    pub cubes: Vec<[u32; 8]>,
    pub node_mass: Vec<f64>,
    /// Outside faces as quads (corners counter-clockwise seen from outside).
    pub faces: Vec<[u32; 4]>,
    pub mass: f64,
    pub unknowns: usize,
}

/// Solve a voxel shape for its lowest modes.
pub fn solid_modes(vox: &Voxels, mat: &Material, o: &Options) -> Result<Solid, String> {
    let [nx, ny, nz] = vox.dims;
    let (sx, sy) = (nx + 1, ny + 1);
    let mut id: HashMap<usize, u32> = HashMap::new();
    let mut nodes = Vec::new();
    let mut cubes = Vec::with_capacity(vox.cells.len());
    for &[i, j, k] in &vox.cells {
        let mut c8 = [0u32; 8];
        for (c, slot) in c8.iter_mut().enumerate() {
            let (ii, jj, kk) = (i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
            let key = (kk * sy + jj) * sx + ii;
            *slot = *id.entry(key).or_insert_with(|| {
                let n = (nodes.len() / 3) as u32;
                nodes.extend_from_slice(&[
                    vox.origin[0] + ii as f64 * vox.h,
                    vox.origin[1] + jj as f64 * vox.h,
                    vox.origin[2] + kk as f64 * vox.h,
                ]);
                n
            });
        }
        cubes.push(c8);
    }
    let nn = nodes.len() / 3;
    let n = 3 * nn;
    let ke = cube_stiffness(vox.h, mat);
    let me = mat.density * vox.h.powi(3) / 8.0;
    let mut m = vec![0.0; n];
    let mut mass = 0.0;
    for (e, c8) in cubes.iter().enumerate() {
        let f = vox.fill[e];
        mass += 8.0 * me * f;
        for &a in c8 {
            for i in 0..3 {
                m[3 * a as usize + i] += me * f;
            }
        }
    }
    let triplets: Vec<Triplet<usize, usize, f64>> = cubes
        .par_iter()
        .enumerate()
        .flat_map_iter(|(e, c8)| {
            let f = vox.fill[e];
            let mut t = Vec::with_capacity(300);
            for a in 0..8 {
                for b in 0..8 {
                    for i in 0..3 {
                        for j in 0..3 {
                            let (gi, gj) = (3 * c8[a] as usize + i, 3 * c8[b] as usize + j);
                            if gj <= gi {
                                t.push(Triplet::new(gi, gj, f * ke[(3 * a + i) * 24 + 3 * b + j]));
                            }
                        }
                    }
                }
            }
            t
        })
        .collect();
    let modes = lowest_modes(triplets, &m, o)?
        .into_iter()
        .map(|md| SolidMode {
            hz: md.hz,
            shape: md.x,
        })
        .collect();
    let node_mass = (0..nn).map(|i| m[3 * i]).collect();
    // Outside faces: cube faces with no neighbouring cube.
    let has: std::collections::HashSet<usize> = vox
        .cells
        .iter()
        .map(|&[i, j, k]| (k * ny + j) * nx + i)
        .collect();
    const FACES: [([isize; 3], [usize; 4]); 6] = [
        ([-1, 0, 0], [0, 4, 6, 2]),
        ([1, 0, 0], [1, 3, 7, 5]),
        ([0, -1, 0], [0, 1, 5, 4]),
        ([0, 1, 0], [2, 6, 7, 3]),
        ([0, 0, -1], [0, 2, 3, 1]),
        ([0, 0, 1], [4, 5, 7, 6]),
    ];
    let mut faces = Vec::new();
    for (e, &[i, j, k]) in vox.cells.iter().enumerate() {
        for (dv, c) in FACES {
            let (ii, jj, kk) = (i as isize + dv[0], j as isize + dv[1], k as isize + dv[2]);
            let inside = ii >= 0
                && jj >= 0
                && kk >= 0
                && (ii as usize) < nx
                && (jj as usize) < ny
                && (kk as usize) < nz;
            if inside && has.contains(&((kk as usize * ny + jj as usize) * nx + ii as usize)) {
                continue;
            }
            faces.push(c.map(|q| cubes[e][q]));
        }
    }
    Ok(Solid {
        modes,
        nodes,
        cubes,
        node_mass,
        faces,
        mass,
        unknowns: n,
    })
}
