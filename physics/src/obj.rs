//! Read a Wavefront OBJ surface as triangles (9 numbers each).
pub fn read_triangles(text: &str) -> Result<Vec<f64>, String> {
    let mut v: Vec<[f64; 3]> = Vec::new();
    let mut tris = Vec::new();
    for (ln, line) in text.lines().enumerate() {
        let mut it = line.split('#').next().unwrap().split_whitespace();
        match it.next() {
            Some("v") => {
                let p: Vec<f64> = it
                    .take(3)
                    .map(|s| {
                        s.parse::<f64>()
                            .map_err(|e| format!("line {}: {e}", ln + 1))
                    })
                    .collect::<Result<_, _>>()?;
                if p.len() != 3 || !p.iter().all(|v| v.is_finite()) {
                    return Err(format!("line {}: vertex needs three numbers", ln + 1));
                }
                v.push([p[0], p[1], p[2]]);
            }
            Some("f") => {
                let idx: Vec<usize> = it
                    .map(|s| {
                        let i: isize = s
                            .split('/')
                            .next()
                            .unwrap_or("")
                            .parse()
                            .map_err(|e| format!("line {}: {e}", ln + 1))?;
                        let i = if i < 0 { v.len() as isize + i } else { i - 1 };
                        if i < 0 || i as usize >= v.len() {
                            Err(format!("line {}: vertex {} does not exist", ln + 1, i + 1))
                        } else {
                            Ok(i as usize)
                        }
                    })
                    .collect::<Result<_, _>>()?;
                if idx.len() < 3 {
                    return Err(format!("line {}: face needs three vertices", ln + 1));
                }
                for k in 1..idx.len().saturating_sub(1) {
                    for &q in &[idx[0], idx[k], idx[k + 1]] {
                        tris.extend_from_slice(&v[q]);
                    }
                }
            }
            _ => {}
        }
    }
    Ok(tris)
}
