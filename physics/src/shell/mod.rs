//! Free thin sheets, including curved and folded quad meshes. Each node has
//! three translations and three rotations. Only translations radiate.
mod element;
mod folds;
mod mesh;
use crate::{
    eigen::{Options, lowest_modes},
    material::Material,
    solid::{Solid, SolidMode},
};
use faer::sparse::Triplet;

pub struct Shell {
    pub points: Vec<[f64; 3]>,
    pub quads: Vec<[u32; 4]>,
    pub thickness: f64,
}
impl Shell {
    pub fn solve(&self, mat: &Material, opts: &Options) -> Result<Solid, String> {
        self.solve_folded(mat, opts, 0.)
    }
    pub fn solve_folded(
        &self,
        mat: &Material,
        opts: &Options,
        crease: f64,
    ) -> Result<Solid, String> {
        Ok(self.solve_faced(mat, opts, crease, None)?.0)
    }

    /// A symmetric stack has no membrane/bending coupling. Integrate the
    /// core normally, then add the two faces as a difference between two
    /// homogeneous plates about the same mid-surface. Return modal loss
    /// factors before discarding rotational degrees of freedom.
    pub fn solve_faced(
        &self,
        mat: &Material,
        opts: &Options,
        crease: f64,
        facing: Option<(Material, f64)>,
    ) -> Result<(Solid, Vec<f64>), String> {
        let h = self.thickness;
        if let Some((_, t)) = facing {
            if !(t > 0. && 2. * t < h) {
                return Err("Both skins must fit inside the total wall thickness.".into());
            }
        }
        let mut skins: Vec<([usize; 24], [[f64; 24]; 24])> = Vec::new();
        if !(h > 0. && h.is_finite()) || self.quads.is_empty() {
            return Err("Shell needs a positive thickness and some facets".into());
        }
        if self.points.iter().flatten().any(|x| !x.is_finite()) {
            return Err("Invalid shell vertex".into());
        }
        if self
            .quads
            .iter()
            .flatten()
            .any(|&q| q as usize >= self.points.len())
        {
            return Err("Invalid shell indices".into());
        }
        let layout = folds::Layout::new(self, crease)?;
        let mut mass = vec![0.; layout.size];
        let mut entries = Vec::with_capacity(self.quads.len() * 300);
        for (a, b, k) in layout.springs {
            for i in 0..3 {
                entries.push(Triplet::new(a + i, a + i, k));
                entries.push(Triplet::new(b + i, b + i, k));
                entries.push(Triplet::new(a.max(b) + i, a.min(b) + i, -k));
            }
        }
        for (face, rot) in self.quads.iter().zip(layout.rotations) {
            let index = |d: usize| {
                if d % 6 < 3 {
                    face[d / 6] as usize * 6 + d % 6
                } else {
                    rot[d / 6] + d % 6 - 3
                }
            };
            let p = face.map(|i| self.points[i as usize]);
            let (k, m, rotary) = if let Some((skin, t)) = facing {
                let inner = h - 2. * t;
                let (mut k, core) = element::matrices(p, inner, mat)?;
                let (mut faces, full) = element::matrices(p, h, &skin)?;
                let (remove, void) = element::matrices(p, inner, &skin)?;
                for i in 0..24 {
                    for j in 0..24 {
                        faces[i][j] -= remove[i][j];
                        k[i][j] += faces[i][j];
                    }
                }
                skins.push((std::array::from_fn(index), faces));
                let m = std::array::from_fn::<_, 4, _>(|i| core[i] + (full[i] - void[i]));
                let inertia = std::array::from_fn::<_, 4, _>(|i| {
                    (core[i] * inner * inner + (full[i] * h * h - void[i] * inner * inner)) / 12.
                });
                (k, m, inertia)
            } else {
                let (k, m) = element::matrices(p, h, mat)?;
                (k, m, m.map(|v| v * h * h / 12.))
            };
            for (corner, &q) in face.iter().enumerate() {
                let node = q as usize * 6;
                for i in 0..3 {
                    mass[node + i] += m[corner];
                    mass[rot[corner] + i] += rotary[corner];
                }
            }
            for (i, row) in k.iter().enumerate() {
                let gi = index(i);
                for (j, &value) in row.iter().enumerate() {
                    let gj = index(j);
                    if gj <= gi && value != 0. {
                        entries.push(Triplet::new(gi, gj, value))
                    }
                }
            }
        }
        if mass.iter().any(|m| *m <= 0. || !m.is_finite()) {
            return Err("Unattached or invalid shell vertex".into());
        }
        let solved = lowest_modes(entries, &mass, opts)?;
        let mut loss = Vec::new();
        if let Some((skin, _)) = facing {
            // x^T K x = omega^2 for a mass-normalised eigenvector.
            // Crease energy gets the core loss. No interface slip or adhesive.
            for mode in &solved {
                let mut face_energy = 0.;
                for (indices, k) in &skins {
                    let local = indices.map(|i| mode.x[i]);
                    for (i, row) in k.iter().enumerate() {
                        face_energy +=
                            local[i] * row.iter().zip(&local).map(|(a, b)| a * b).sum::<f64>();
                    }
                }
                let fraction =
                    (face_energy / (std::f64::consts::TAU * mode.hz).powi(2)).clamp(0., 1.);
                loss.push(mat.loss + (skin.loss - mat.loss) * fraction);
            }
        }
        let modes = solved
            .into_iter()
            .map(|m| SolidMode {
                hz: m.hz,
                shape: m
                    .x
                    .chunks_exact(6)
                    .take(self.points.len())
                    .flat_map(|v| v[..3].iter().copied())
                    .collect(),
            })
            .collect();
        let node_mass: Vec<_> = mass
            .iter()
            .step_by(6)
            .take(self.points.len())
            .copied()
            .collect();
        Ok((
            Solid {
                mass: node_mass.iter().sum(),
                node_mass,
                unknowns: mass.len(),
                nodes: self.points.iter().flatten().copied().collect(),
                faces: self.quads.clone(),
                modes,
                cubes: vec![],
            },
            loss,
        ))
    }
}
