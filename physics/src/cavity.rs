//! Uniform trapped air as a rank-one stiffness in the shell's modal basis.
//! This assumes the cavity is acoustically compact, with no leak or air modes.
use crate::render::{Air, Object, RenderMode};
use faer::{Mat, Side};
use std::{collections::BTreeMap, f64::consts::TAU};

impl Object {
    pub fn trap_air(&mut self, air: &Air) -> Result<(), String> {
        let mut edges = BTreeMap::new();
        for q in &self.faces {
            for i in 0..4 {
                let (a, b) = (q[i], q[(i + 1) % 4]);
                let entry = edges.entry((a.min(b), a.max(b))).or_insert((0, 0));
                entry.0 += 1;
                entry.1 += if a < b { 1 } else { -1 };
            }
        }
        if edges.values().any(|&p| p != (2, 0)) || !self.volume.is_finite() || self.volume <= 1e-12
        {
            return Err(
                "Trapped air requires a closed shell with consistent face directions.".into(),
            );
        }
        let n = self.modes.len();
        if n == 0 {
            return Ok(());
        }
        let b = self
            .modes
            .iter()
            .map(|m| {
                m.un.iter()
                    .zip(&self.face)
                    .map(|(u, f)| u * f.area)
                    .sum::<f64>()
            })
            .collect::<Vec<_>>();
        let k = air.density * air.speed.powi(2) / self.volume;
        let matrix = Mat::from_fn(n, n, |i, j| {
            k * b[i] * b[j]
                + if i == j {
                    (TAU * self.modes[i].hz).powi(2)
                } else {
                    0.
                }
        });
        let eig = matrix
            .self_adjoint_eigen(Side::Lower)
            .map_err(|_| "Could not solve the coupled cavity")?;
        let mut modes = vec![];
        for i in 0..n {
            let hz = eig.S()[i].sqrt() / TAU;
            if !hz.is_finite() {
                return Err("Nonfinite cavity frequency".into());
            }
            if hz > 20000. {
                continue;
            }
            let mut mixed_loss = 0.;
            let mut structural_energy = 0.;
            let mut shape = vec![0.; self.nodes.len()];
            let mut un = vec![0.; self.faces.len()];
            for (j, mode) in self.modes.iter().enumerate() {
                let c = eig.U()[(j, i)];
                if c.abs() < 1e-12 {
                    continue;
                }
                let weight = (c * mode.hz).powi(2);
                mixed_loss += weight * mode.loss;
                structural_energy += weight;
                for (out, v) in shape.iter_mut().zip(&mode.shape) {
                    *out += c * v
                }
                for (out, v) in un.iter_mut().zip(&mode.un) {
                    *out += c * v
                }
            }
            modes.push(RenderMode {
                // Approximate damping by the diagonal dry modal energies.
                loss: if self.modes.iter().all(|m| m.loss == self.material.loss)
                    || structural_energy == 0.
                {
                    self.material.loss
                } else {
                    mixed_loss / structural_energy
                },
                hz,
                shape,
                un,
                radiation_decay: 0.,
            });
        }
        modes.sort_by(|a, b| a.hz.total_cmp(&b.hz));
        self.modes = modes;
        self.update_radiation(air);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        material,
        render::{AIR, Object},
    };
    use std::f64::consts::TAU;
    fn cube() -> Object {
        let nodes = vec![
            -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5,
            0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
        ];
        let faces = vec![
            [3, 2, 1, 0],
            [4, 5, 6, 7],
            [0, 1, 5, 4],
            [1, 2, 6, 5],
            [2, 3, 7, 6],
            [3, 0, 4, 7],
        ];
        let mut shear = nodes.clone();
        for v in shear.chunks_exact_mut(3) {
            v[1] *= -1.;
            v[2] = 0.;
        }
        Object::new(
            nodes.clone(),
            faces,
            [0.; 3],
            1.,
            material::named("cardboard").unwrap(),
            vec![(30., shear), (50., nodes)],
            &AIR,
        )
    }
    #[test]
    fn volume_preserving_mode_unchanged() {
        let mut o = cube();
        o.trap_air(&AIR).unwrap();
        assert!((o.modes[0].hz - 30.).abs() < 1e-8);
        let expected = ((50. * TAU).powi(2) + 9. * AIR.density * AIR.speed.powi(2)).sqrt() / TAU;
        assert!((o.modes[1].hz - expected).abs() < 1e-8);
    }
    #[test]
    fn open_or_reversed_face_rejected() {
        let mut o = cube();
        o.faces[0].reverse();
        assert!(o.trap_air(&AIR).is_err());
        o.faces.pop();
        assert!(o.trap_air(&AIR).is_err());
    }
}
