//! Lowest vibration modes of a free object: K x = λ M x with sparse symmetric stiffness K and
//! diagonal (lumped) mass M, found by shift-invert Lanczos on M^½ (K + σM)⁻¹ M^½.
use faer::dyn_stack::{MemStack, StackReq};
use faer::linalg::solvers::Solve;
use faer::matrix_free::LinOp;
use faer::matrix_free::eigen::{
    PartialEigenParams, partial_self_adjoint_eigen, partial_self_adjoint_eigen_scratch,
};
use faer::reborrow::ReborrowMut;
use faer::sparse::linalg::solvers::Llt;
use faer::sparse::{SparseColMat, Triplet};
use faer::{Col, Mat, MatMut, MatRef, Par, Side};
use std::f64::consts::PI;

pub struct Options {
    /// Modes wanted (not counting rigid-body motions).
    pub count: usize,
    /// Drop modes above this.
    pub max_hz: f64,
    /// Motions below this are rigid-body motions of the free object and are dropped.
    pub min_hz: f64,
    /// Shift that makes the free object's stiffness factorable.
    pub shift_hz: f64,
    /// Relative accuracy of each eigenvalue.
    pub tolerance: f64,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            count: 50,
            max_hz: f64::INFINITY,
            min_hz: 8.0,
            shift_hz: 30.0,
            tolerance: 1e-10,
        }
    }
}

pub struct Mode {
    pub hz: f64,
    /// Mass-normalised: xᵀ M x = 1.
    pub x: Vec<f64>,
}

#[derive(Debug)]
struct ShiftInvert {
    llt: Llt<usize, f64>,
    sqrt_m: Vec<f64>,
}

impl LinOp<f64> for ShiftInvert {
    fn apply_scratch(&self, _rhs_ncols: usize, _par: Par) -> StackReq {
        StackReq::EMPTY
    }
    fn nrows(&self) -> usize {
        self.sqrt_m.len()
    }
    fn ncols(&self) -> usize {
        self.sqrt_m.len()
    }
    fn apply(
        &self,
        mut out: MatMut<'_, f64>,
        rhs: MatRef<'_, f64>,
        _par: Par,
        _stack: &mut MemStack,
    ) {
        for j in 0..rhs.ncols() {
            for i in 0..rhs.nrows() {
                out[(i, j)] = rhs[(i, j)] * self.sqrt_m[i];
            }
        }
        self.llt.solve_in_place(out.rb_mut());
        for j in 0..out.ncols() {
            for i in 0..out.nrows() {
                out[(i, j)] *= self.sqrt_m[i];
            }
        }
    }
    fn conj_apply(
        &self,
        out: MatMut<'_, f64>,
        rhs: MatRef<'_, f64>,
        par: Par,
        stack: &mut MemStack,
    ) {
        self.apply(out, rhs, par, stack)
    }
}

/// `k`: stiffness entries (row ≥ col only; duplicates are summed). `m`: diagonal mass.
/// Returns modes from the lowest up.
pub fn lowest_modes(
    k: Vec<Triplet<usize, usize, f64>>,
    m: &[f64],
    o: &Options,
) -> Result<Vec<Mode>, String> {
    let n = m.len();
    let sigma = (2.0 * PI * o.shift_hz).powi(2);
    let mut k = k;
    for (i, &mi) in m.iter().enumerate() {
        k.push(Triplet::new(i, i, sigma * mi));
    }
    let a = SparseColMat::<usize, f64>::try_new_from_triplets(n, n, &k)
        .map_err(|e| format!("{e:?}"))?;
    drop(k);
    let llt = a
        .sp_cholesky(Side::Lower)
        .map_err(|e| format!("stiffness is not positive definite: {e:?}"))?;
    drop(a);
    let op = ShiftInvert {
        llt,
        sqrt_m: m.iter().map(|v| v.sqrt()).collect(),
    };
    // With a pitch limit, start small and grow the request until the highest mode found passes it:
    // the work grows quickly with the number of modes asked for.
    let mut want = if o.max_hz.is_finite() {
        o.count.min(40)
    } else {
        o.count
    };
    loop {
        let mut modes = solve(&op, sigma, want, o.tolerance, n);
        modes.retain(|md| md.hz >= o.min_hz);
        let enough = !o.max_hz.is_finite()
            || modes.last().is_some_and(|md| md.hz > o.max_hz)
            || want >= o.count
            || modes.len() < want.saturating_sub(10);
        if enough {
            modes.retain(|md| md.hz <= o.max_hz);
            modes.truncate(o.count);
            return Ok(modes);
        }
        want = (2 * want).min(o.count);
    }
}

fn solve(op: &ShiftInvert, sigma: f64, count: usize, tolerance: f64, n: usize) -> Vec<Mode> {
    // Rigid-body motions (6) come out first; ask for a few spare.
    let want = (count + 10).min(n);
    let params = PartialEigenParams {
        min_dim: (2 * want).max(40).min(n),
        max_dim: (4 * want).max(80).min(n),
        ..Default::default()
    };
    let par = faer::get_global_parallelism();
    let mut vecs = Mat::<f64>::zeros(n, want);
    let mut vals = vec![0.0; want];
    let mut seed = 1u64;
    let v0 = Col::<f64>::from_fn(n, |_| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 11) as f64 / (1u64 << 53) as f64 - 0.5
    });
    let v0 = &v0 * (1.0 / v0.norm_l2());
    let mut mem =
        faer::dyn_stack::MemBuffer::new(partial_self_adjoint_eigen_scratch(op, want, par, params));
    let info = partial_self_adjoint_eigen(
        vecs.as_mut(),
        &mut vals,
        op,
        v0.as_ref(),
        tolerance,
        par,
        MemStack::new(&mut mem),
        params,
    );
    let mut modes: Vec<Mode> = (0..info.n_converged_eigen)
        .filter(|&j| vals[j] > 0.0)
        .map(|j| {
            let lam = 1.0 / vals[j] - sigma;
            let hz = lam.max(0.0).sqrt() / (2.0 * PI);
            let x = (0..n).map(|i| vecs[(i, j)] / op.sqrt_m[i]).collect();
            Mode { hz, x }
        })
        .collect();
    modes.sort_by(|a, b| a.hz.total_cmp(&b.hz));
    modes
}
