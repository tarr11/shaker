use super::*;

fn mode_list(o: &Object) -> Vec<Value> {
    let modes: Vec<_> = o
        .modes
        .iter()
        .map(|m| {
            let decay = m.radiation_decay + std::f64::consts::PI * m.hz * m.loss;
            json!({"hz":m.hz,"t60":1000f64.ln()/decay})
        })
        .collect();
    modes
}

impl Studio {
    /// Compact SI diagnostics for agents. Skip the viewer's vertex arrays.
    pub fn resonances(&mut self, r: &Recipe) -> Result<Value, String> {
        let b = self.prepare(r)?;
        Ok(
            json!({"name":r.name,"material":r.material,"size_mm":r.size_mm,
            "mass_kg":b.object.mass,"modes":mode_list(&b.object),"warnings":b.warnings,
            "limited":b.limited,"cells":b.cells,"cell_mm":b.cube*1000.}),
        )
    }

    /// Return the actual exterior of the retained solid in the same coordinates
    /// as the source view. The displacement vectors share a single scale.
    pub fn inspect(&mut self, r: &Recipe, mode: usize) -> Result<Value, String> {
        let b = self.prepare(r)?;
        let o = &b.object;
        if mode >= o.modes.len().max(1) {
            return Err("No such resonance".into());
        }
        let size = r.size_mm / 1000.;
        let positions: Vec<_> = o.nodes.iter().map(|v| (v / size) as f32).collect();
        let displacement: Vec<_> = if let Some(m) = o.modes.get(mode) {
            let amplitude = m
                .shape
                .chunks_exact(3)
                .map(|v| v.iter().map(|x| x * x).sum::<f64>().sqrt())
                .fold(0., f64::max);
            if amplitude <= 0. {
                return Err("Mode has no displacement".into());
            }
            m.shape.iter().map(|v| (v / amplitude) as f32).collect()
        } else {
            vec![0.; positions.len()]
        };
        let align: Vec<_> = o
            .normals
            .iter()
            .enumerate()
            .map(|(i, n)| {
                (0..3)
                    .map(|k| n[k] * displacement[i * 3 + k] as f64)
                    .sum::<f64>() as f32
            })
            .collect();
        let modes = mode_list(o);
        Ok(
            json!({"positions":positions,"quads":o.faces,"displacement":displacement,
            "normal_motion":align,"modes":modes,"cell_mm":b.cube*1000.,
            "cells":b.cells,"warnings":b.warnings}),
        )
    }
}
