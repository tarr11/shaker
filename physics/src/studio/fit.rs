//! Estimate effective homogeneous bulk properties from one measured mode.
//! A fit depends on geometry and resolution. It never alters the output signal.
use super::*;
use std::f64::consts::PI;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Properties {
    pub young_gpa: f64,
    pub density_kg_m3: f64,
    pub loss: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Measurement {
    pub first_hz: f64,
    pub mass_kg: Option<f64>,
    pub t60_seconds: Option<f64>,
}

impl Properties {
    pub fn validate(&self) -> Result<(), String> {
        if !(0.0001..=2000.).contains(&self.young_gpa)
            || !(10.0..=30000.).contains(&self.density_kg_m3)
            || !(0.00001..=0.5).contains(&self.loss)
        {
            return Err("Check the material. Expected 0.0001–2000 GPa, 10–30000 kg/m³ and loss 0.00001–0.5.".into());
        }
        Ok(())
    }
}

impl Recipe {
    pub fn substance(&self) -> Result<material::Material, String> {
        let mut m = material::named(&self.material).ok_or("Unknown material")?;
        if let Some(p) = &self.properties {
            p.validate()?;
            m.density = p.density_kg_m3;
            m.young = p.young_gpa * 1e9;
            m.loss = p.loss;
        }
        Ok(m)
    }
}
impl Studio {
    pub fn fit(&mut self, r: &Recipe, measurement: &Measurement) -> Result<Properties, String> {
        if r.facing.is_some() {
            return Err("Fit the core material before adding skins.".into());
        }
        if r.sealed {
            return Err("Fit the material on an unsealed sample before adding trapped air.".into());
        }
        if r.crease_n > 0. {
            return Err("Fit the sheet material on a flat sample. A crease changes the frequency independently of the sheet.".into());
        }
        let target = measurement.first_hz;
        if !(20.0..=20000.).contains(&target) {
            return Err("First frequency must be 20–20000 Hz".into());
        }
        let body = self.prepare(r)?;
        let o = &body.object;
        let m = o.material;
        if o.modes.is_empty() {
            return Err("No audible mode available to fit".into());
        }
        let mass_ratio = measurement.mass_kg.unwrap_or(o.mass) / o.mass;
        if !(0.5..=2.).contains(&mass_ratio) {
            return Err("Measured mass differs by more than a factor of two. Check scale, wall and material before fitting.".into());
        }
        let mut p = Properties {
            density_kg_m3: mass_ratio * m.density,
            young_gpa: m.young * 1e-9 * mass_ratio * (target / o.modes[0].hz).powi(2),
            loss: m.loss,
        };
        p.validate()?;
        if let Some(seconds) = measurement.t60_seconds {
            if !(0.005..=60.).contains(&seconds) {
                return Err("Decay time must be 0.005–60 seconds".into());
            }
            let mut fitted = r.clone();
            fitted.properties = Some(p.clone());
            let tuned = o.retune(fitted.substance()?, 1., f64::INFINITY, &AIR);
            let rad = tuned.modes[0].radiation_decay;
            p.loss = (1000f64.ln() / seconds - rad) / (PI * target);
            if p.loss <= 0. {
                return Err("Measured decay is longer than radiation alone allows. Check the mode or geometry.".into());
            }
        }
        p.validate()?;
        Ok(p)
    }
}

impl Recipe {
    /// Inverse construction for a single skin. Estimate effective thickness
    /// using the same occupied grid and connectivity threshold as the solver.
    /// Retain the best sample because the grid can change during the search.
    pub fn fit_wall(&self, mass_kg: f64) -> Result<Value, String> {
        if !mass_kg.is_finite() || mass_kg <= 0. {
            return Err("Enter a positive measured mass".into());
        }
        let density = self.substance()?.density;
        if self.facing.is_some() {
            return Err("Remove the skins before fitting wall thickness.".into());
        }
        if self.shell {
            let tris = self.mesh()?;
            let area = tris
                .chunks_exact(9)
                .map(|p| {
                    let a = [0, 1, 2].map(|i| p[i + 3] - p[i]);
                    let b = [0, 1, 2].map(|i| p[i + 6] - p[i]);
                    (0..3)
                        .map(|i| {
                            let j = (i + 1) % 3;
                            let k = (i + 2) % 3;
                            (a[j] * b[k] - a[k] * b[j]).powi(2)
                        })
                        .sum::<f64>()
                        .sqrt()
                        * 0.5
                })
                .sum::<f64>()
                * (self.size_mm / 1000.).powi(2);
            let mm = 1000. * mass_kg / (density * area);
            if !(0.05..=0.3 * self.size_mm).contains(&mm) {
                return Err("Check measured mass and surface area".into());
            }
            return Ok(json!({"wall_mm":mm,"mass_kg":mass_kg,"relative_error":0.}));
        }
        let size = self.size_mm / 1000.;
        let mut tris = self.mesh()?;
        for x in &mut tris {
            *x *= size
        }
        let (mut lo, mut hi) = (0., self.size_mm * 0.30);
        let mut best = (0., 0., f64::INFINITY);
        for _ in 0..13 {
            let mid = (lo + hi) / 2.;
            let vox = grid(&tris, size, mid, self.detail);
            let kg = vox.volume() * density;
            let err = (kg / mass_kg - 1.).abs();
            if vox.cells.len() >= 10 && err < best.2 {
                best = (mid, kg, err)
            }
            if err < 0.005 {
                break;
            }
            if kg < mass_kg { lo = mid } else { hi = mid }
        }
        if best.2 > 0.05 {
            return Err("Cannot match mass within 5%. Check size, material and resolution.".into());
        }
        Ok(json!({"wall_mm":best.0,"mass_kg":best.1,"relative_error":best.2}))
    }
}

/// One-to-one, order-preserving associations. Prefer the largest number
/// of matches within tolerance, then the lowest total relative error.
fn associate(recorded: &[f64], predicted: &[f64]) -> Vec<Option<usize>> {
    #[derive(Clone, Copy, Default)]
    struct Cell {
        count: usize,
        error: f64,
        step: u8,
    }
    impl Cell {
        fn beats(self, other: Self) -> bool {
            self.count > other.count || (self.count == other.count && self.error < other.error)
        }
    }
    let mut table = vec![vec![Cell::default(); predicted.len() + 1]; recorded.len() + 1];
    for (i, &a) in recorded.iter().enumerate() {
        for (j, &b) in predicted.iter().enumerate() {
            let mut best = Cell {
                step: 0,
                ..table[i][j + 1]
            };
            let skip = Cell {
                step: 1,
                ..table[i + 1][j]
            };
            if skip.beats(best) {
                best = skip
            }
            let relative = (a - b).abs() / a;
            if relative <= 0.02 {
                let before = table[i][j];
                let take = Cell {
                    count: before.count + 1,
                    error: before.error + relative,
                    step: 2,
                };
                if take.beats(best) {
                    best = take
                }
            }
            table[i + 1][j + 1] = best;
        }
    }
    let mut result = vec![None; recorded.len()];
    let (mut i, mut j) = (recorded.len(), predicted.len());
    while i > 0 && j > 0 {
        match table[i][j].step {
            0 => i -= 1,
            1 => j -= 1,
            _ => {
                i -= 1;
                j -= 1;
                result[i] = Some(j);
            }
        }
    }
    result
}
impl Studio {
    pub fn compare_peaks(
        &mut self,
        r: &Recipe,
        peaks: &[crate::measure::Peak],
        anchor: Option<usize>,
    ) -> Result<Value, String> {
        if !(1..=20).contains(&peaks.len())
            || anchor.is_some_and(|i| i >= peaks.len())
            || !peaks.iter().all(|p| (20.0..=20001.).contains(&p.hz))
            || peaks.windows(2).any(|a| a[0].hz >= a[1].hz)
        {
            return Err("Supply one to twenty measured peaks in frequency order.".into());
        }
        let body = self.prepare(r)?;
        let modes = &body.object.modes;
        if modes.is_empty() {
            return Err("No audible modes to compare.".into());
        }
        let offset = anchor.map_or(0, |i| i + 1);
        let skip = usize::from(anchor.is_some());
        let measured = peaks[offset..].iter().map(|p| p.hz).collect::<Vec<_>>();
        let predicted = modes[skip..].iter().map(|m| m.hz).collect::<Vec<_>>();
        let matches = associate(&measured, &predicted);
        let rows = peaks
            .iter()
            .enumerate()
            .map(|(i, p)| {
                let (kind, index) = if anchor == Some(i) {
                    ("reference", Some(0))
                } else if i < offset {
                    ("below reference", None)
                } else if let Some(j) = matches[i - offset] {
                    ("match", Some(j + skip))
                } else {
                    ("unmatched", None)
                };
                let mode=index.map(|j|{
                let m=&modes[j];
                let t=1000_f64.ln()/(m.radiation_decay+PI*m.hz*m.loss);
                json!({"number":j+1,"hz":m.hz,"t60_seconds":t,"error_percent":100.*(m.hz/p.hz-1.)})
            });
                json!({"recording":p,"model":mode,"kind":kind})
            })
            .collect::<Vec<_>>();
        Ok(
            json!({"rows":rows,"matched":matches.iter().flatten().count(),"scored":matches.len(),
          "limited":body.limited,"highest_hz":modes.last().unwrap().hz,"mode_count":modes.len()}),
        )
    }
}

#[cfg(test)]
mod matching {
    use super::associate;
    #[test]
    fn ordered_matching() {
        assert_eq!(associate(&[100., 102.], &[101.5]), vec![None, Some(0)]);
        assert_eq!(
            associate(&[100., 101.], &[98.5, 100.]),
            vec![Some(0), Some(1)]
        );
        assert_eq!(
            associate(&[100., 200.], &[80., 198., 201.]),
            vec![None, Some(2)]
        );
        assert_eq!(associate(&[100.], &[]), vec![None]);
    }
}
