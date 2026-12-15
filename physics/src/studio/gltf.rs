//! Static glTF and GLB scenes. Read embedded geometry only. Material names
//! are hints for one homogeneous material per node, with no texture reads.
use super::{
    Recipe,
    usd::{self, Entry},
};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine, engine::general_purpose::STANDARD};
use gltf::{Node, buffer::Source, mesh::Mode};
use std::{collections::HashSet, fmt::Write};

type Linear = [[f64; 3]; 3];
fn transform(columns: Linear, p: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|j| (0..3).map(|i| columns[i][j] * p[i]).sum())
}
fn extract(node: &Node, world: Linear, buffers: &[Vec<u8>]) -> Result<Recipe> {
    ensure!(
        node.skin().is_none(),
        "Bake skinned meshes to static geometry"
    );
    let mesh = node.mesh().context("Missing mesh")?;
    let name = node
        .name()
        .filter(|n| !n.is_empty())
        .or(mesh.name())
        .unwrap_or("Prop");
    let mut obj = String::new();
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    let mut offset = 0usize;
    let mut triangles = 0;
    let mut materials = HashSet::new();
    for primitive in mesh.primitives() {
        ensure!(
            primitive.mode() == Mode::Triangles,
            "Triangulate this mesh first"
        );
        ensure!(
            primitive.morph_targets().next().is_none(),
            "Bake morph targets first"
        );
        if let Some(m) = primitive.material().name().and_then(usd::named_material) {
            materials.insert(m);
        }
        let positions = primitive
            .get(&gltf::Semantic::Positions)
            .context("Missing positions")?;
        let count = positions.count();
        ensure!(
            count > 0 && count <= 450000 - offset,
            "Too many or missing positions"
        );
        let num = primitive.indices().map_or(count, |a| a.count());
        ensure!(
            num.is_multiple_of(3) && num > 0 && num / 3 <= 150000 - triangles,
            "Invalid triangle count"
        );
        triangles += num / 3;
        let reader = primitive.reader(|buffer| buffers.get(buffer.index()).map(Vec::as_slice));
        let mut seen = 0;
        for p in reader
            .read_positions()
            .context("Missing embedded positions")?
        {
            let p = transform(world, p.map(f64::from));
            for i in 0..3 {
                ensure!(p[i].is_finite(), "Invalid position");
                lo[i] = lo[i].min(p[i]);
                hi[i] = hi[i].max(p[i]);
            }
            writeln!(obj, "v {} {} {}", p[0], p[1], p[2])?;
            seen += 1;
        }
        ensure!(seen == count, "Incomplete position buffer");
        let indices: Vec<u32> = if primitive.indices().is_some() {
            reader
                .read_indices()
                .context("Missing embedded indices")?
                .into_u32()
                .collect()
        } else {
            (0..count as u32).collect()
        };
        ensure!(indices.len() == num, "Incomplete indices");
        for tri in indices.chunks_exact(3) {
            let [a, b, c] = [tri[0], tri[1], tri[2]].map(|i| i as usize);
            ensure!(
                a < count && b < count && c < count,
                "Index outside position buffer"
            );
            writeln!(
                obj,
                "f {} {} {}",
                offset + a + 1,
                offset + b + 1,
                offset + c + 1
            )?;
        }
        offset += count;
    }
    ensure!(
        materials.len() <= 1,
        "Split this node by material before baking"
    );
    let mut r = usd::labelled(name, obj);
    if let Some(m) = materials.into_iter().next() {
        r.material = m.into()
    }
    r.size_mm = (0..3).map(|i| 1000. * (hi[i] - lo[i])).fold(0., f64::max);
    r.mesh().map_err(anyhow::Error::msg)?;
    Ok(r)
}

pub fn scene(bytes: &[u8]) -> Result<Vec<Entry>> {
    let file = gltf::Gltf::from_slice(bytes)?;
    let mut buffers = vec![];
    for buffer in file.buffers() {
        let data = match buffer.source() {
            Source::Bin => file
                .blob
                .as_ref()
                .context("Missing GLB binary chunk")?
                .clone(),
            Source::Uri(uri) => {
                let (meta, data) = uri
                    .split_once(',')
                    .context("Embed buffers or export a GLB")?;
                ensure!(
                    meta.starts_with("data:") && meta.ends_with(";base64"),
                    "Expected an embedded base64 buffer"
                );
                STANDARD.decode(data)?
            }
        };
        ensure!(data.len() >= buffer.length(), "Truncated glTF buffer");
        buffers.push(data);
    }
    let scene = file
        .default_scene()
        .or_else(|| file.scenes().next())
        .context("No scene found")?;
    let identity = [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]];
    let mut pending: Vec<_> = scene
        .nodes()
        .map(|n| (n, identity, String::new(), 0))
        .collect();
    pending.reverse();
    let mut rows = vec![];
    let mut visited = HashSet::new();
    let mut total = 0;
    while let Some((node, parent, prefix, depth)) = pending.pop() {
        ensure!(visited.insert(node.index()), "Node is shared or cyclic");
        ensure!(depth <= 128, "Scene hierarchy is too deep");
        let path = format!(
            "{prefix}/{}[{}]",
            node.name().unwrap_or("Node"),
            node.index()
        );
        ensure!(path.len() < 4096, "Scene path too long");
        let matrix = node.transform().matrix();
        // A translation drops out of a centred dry prop.
        let world = std::array::from_fn(|i| {
            transform(parent, std::array::from_fn(|j| matrix[i][j] as f64))
        });
        if node.mesh().is_some() {
            let result = extract(&node, world, &buffers);
            if let Ok(r) = &result {
                total += r.obj.len()
            }
            if total > 64 * 1024 * 1024 {
                bail!("Split this scene into smaller groups")
            }
            rows.push(Entry {
                path: path.clone(),
                outcome: result.map_err(|e| format!("{path}: {e:#}")),
            });
        }
        for child in node.children().collect::<Vec<_>>().into_iter().rev() {
            pending.push((child, world, path.clone(), depth + 1))
        }
    }
    ensure!(!rows.is_empty(), "No mesh nodes in this scene");
    Ok(rows)
}
