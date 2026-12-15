//! Static USD mesh exchange. One flattened layer in memory. Never resolve
//! references against the server's filesystem.
use super::{Recipe, library};
use anyhow::{Context, Result, ensure};
use openusd::{ar, gf, sdf, usd};
use openusd_schemas::geom::{self, Mesh, XformCache};
use std::fmt::Write;

struct Inline;
impl ar::Resolver for Inline {
    fn create_identifier(&self, path: &str, _: Option<&ar::ResolvedPath>) -> String {
        path.into()
    }
    fn resolve(&self, _: &str) -> Option<ar::ResolvedPath> {
        None
    }
    fn resolve_for_new_asset(&self, _: &str) -> Option<ar::ResolvedPath> {
        None
    }
    fn open_asset(&self, _: &ar::ResolvedPath) -> std::io::Result<Box<dyn ar::Asset>> {
        Err(std::io::ErrorKind::NotFound.into())
    }
}

pub(super) fn named_material(label: &str) -> Option<&'static str> {
    let label = label.to_ascii_lowercase();
    if let Some(id) = super::materials::names().into_iter().find(|id| *id == label) {
        return Some(id);
    }
    let label = label.replace("aluminum", "aluminium");
    super::MATERIALS.iter().copied().find(|m| label.contains(m))
}

/// Label defaults only stand in for information absent from the mesh.
pub fn labelled(name: &str, obj: String) -> Recipe {
    let label = name
        .to_ascii_lowercase()
        .replace("cardboard", "")
        .replace("mug", "cup")
        .replace("box", "case");
    let mut presets = library();
    let idx = presets
        .iter()
        .position(|r| label.contains(&r.name.to_ascii_lowercase()))
        .unwrap_or(4);
    let mut r = presets.swap_remove(idx);
    r.obj = obj;
    r.name = name.into();
    if let Some(m) = named_material(name) {
        r.material = m.to_string();
    }
    r
}

/// Nearest direct all-purpose binding in a flattened asset. No collection
/// resolution, per-face materials, shader evaluation or strength overrides.
fn binding(prim: &usd::Prim) -> Result<Option<sdf::Path>> {
    let mut cursor = Some(prim.clone());
    while let Some(p) = cursor {
        if p.path().to_string() == "/" {
            break;
        }
        let targets = p.relationship("material:binding").targets()?;
        ensure!(
            targets.len() <= 1,
            "Ambiguous material:binding on {}",
            p.path()
        );
        if let Some(target) = targets.into_iter().next() {
            return Ok(Some(target));
        }
        cursor = p.parent();
    }
    Ok(None)
}

fn properties(p: &usd::Prim) -> Result<Option<super::Properties>> {
    let young = p.attribute("soundlab:youngGPa").get::<f64>()?;
    let density = p.attribute("soundlab:densityKgM3").get::<f64>()?;
    let loss = p.attribute("soundlab:loss").get::<f64>()?;
    if young.is_none() && density.is_none() && loss.is_none() {
        return Ok(None);
    }
    Ok(Some(super::Properties {
        young_gpa: young.context("Specify stiffness for custom material")?,
        density_kg_m3: density.context("Specify density for custom material")?,
        loss: loss.context("Specify loss for custom material")?,
    }))
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Entry {
    pub path: String,
    pub outcome: std::result::Result<Recipe, String>,
}

/// For single-object operations any invalid mesh is an error.
pub fn read(bytes: Vec<u8>) -> Result<Vec<Recipe>> {
    scene(bytes)?
        .into_iter()
        .map(|e| e.outcome.map_err(anyhow::Error::msg))
        .collect()
}

/// A bad mesh should not prevent the rest of the level from baking.
pub fn scene(bytes: Vec<u8>) -> Result<Vec<Entry>> {
    let layer = sdf::Layer::from_bytes("asset.usd", bytes)?;
    let stage = usd::Stage::builder()
        .schema_registry(openusd_schemas::schema_registry())
        .resolver(Inline)
        .open_layer(layer)?;
    let scale = geom::stage_meters_per_unit(&stage)? * 1000.;
    ensure!(scale.is_finite() && scale > 0., "Invalid metersPerUnit");
    let z_up = geom::stage_up_axis(&stage)? == geom::UpAxis::Z;
    let mut xf = XformCache::new(None);
    let mut paths = vec![];
    stage.traverse(usd::PrimPredicate::DEFAULT, |p| paths.push(p.clone()))?;
    let mut recipes = vec![];
    for path in paths {
        let prim = stage.prim(path.clone())?;
        if prim.type_name()?.as_deref() != Some("Mesh") {
            continue;
        }
        let extract = || -> Result<Recipe> {
            let points = prim
                .attribute("points")
                .get::<Vec<gf::Vec3f>>()?
                .context("Mesh needs static points")?;
            let counts = prim
                .attribute("faceVertexCounts")
                .get::<Vec<i32>>()?
                .context("Mesh needs face counts")?;
            let indices = prim
                .attribute("faceVertexIndices")
                .get::<Vec<i32>>()?
                .context("Mesh needs face indices")?;
            Mesh::validate_topology(&indices, &counts, points.len())?;
            ensure!(counts.iter().all(|&n| n >= 3), "Invalid face on {path}");
            ensure!(
                indices.len() - 2 * counts.len() <= 150000,
                "Too many triangles in {path}"
            );
            let to_world = xf.local_to_world_transform(&prim)?;
            let mut obj = String::new();
            let mut lo = [f64::INFINITY; 3];
            let mut hi = [f64::NEG_INFINITY; 3];
            for p in points {
                // A rigid translation does not change a dry object. Keep the
                // linear transform and share solves across translated copies.
                let q = to_world.transform_dir(p.into());
                let pos = if z_up {
                    [q[0], q[2], -q[1]]
                } else {
                    [q[0], q[1], q[2]]
                };
                for k in 0..3 {
                    lo[k] = lo[k].min(pos[k]);
                    hi[k] = hi[k].max(pos[k]);
                }
                writeln!(obj, "v {} {} {}", pos[0], pos[1], pos[2])?;
            }
            let mut offset = 0;
            for n in counts {
                obj.push('f');
                for i in &indices[offset..offset + n as usize] {
                    write!(obj, " {}", i + 1)?;
                }
                obj.push('\n');
                offset += n as usize;
            }
            let mut r = labelled(path.name().unwrap_or("Prop"), obj);
            r.size_mm = (0..3).map(|k| (hi[k] - lo[k]) * scale).fold(0., f64::max);
            let explicit = prim.attribute("soundlab:material").get::<String>()?;
            r.properties = properties(&prim)?;
            if let Some(v) = explicit {
                r.material = v;
            } else if let Some(target) = binding(&prim)? {
                let mat = stage.prim(target.clone())?;
                ensure!(
                    mat.is_valid()? && mat.type_name()?.as_deref() == Some("Material"),
                    "Missing Material at {target}"
                );
                if let Some(name) = mat
                    .attribute("soundlab:material")
                    .get::<String>()?
                    .or_else(|| target.name().and_then(named_material).map(str::to_owned))
                {
                    r.material = name;
                }
                if r.properties.is_none() {
                    r.properties = properties(&mat)?;
                }
            }
            if let Some(v) = prim.attribute("soundlab:wallMm").get::<f64>()? {
                r.wall_mm = v
            }
            r.facing = match (
                prim.attribute("soundlab:skinMaterial").get::<String>()?,
                prim.attribute("soundlab:skinMm").get::<f64>()?,
            ) {
                (Some(material), Some(thickness_mm)) => Some(super::Facing {
                    material,
                    thickness_mm,
                }),
                (None, None) => None,
                _ => anyhow::bail!("Set both skinMaterial and skinMm"),
            };
            for &(tool, params) in super::CONTROLS {
                for param in params {
                    let attr = format!("soundlab:contact:{tool}:{}", param.key);
                    if let Some(value) = prim.attribute(&attr).get::<f64>()? {
                        r.contacts
                            .entry(tool.into())
                            .or_default()
                            .insert(param.key.into(), value);
                    }
                }
            }
            r.receiver = prim.attribute("soundlab:receiver").get::<[f64; 3]>()?;
            if let Some(v) = prim.attribute("soundlab:point").get::<[f64; 3]>()? {
                r.point = v
            }
            if let Some(v) = prim.attribute("soundlab:speed").get::<f64>()? {
                r.speed = v
            }
            if let Some(v) = prim.attribute("soundlab:striker").get::<String>()? {
                r.striker = v
            }
            if let Some(v) = prim.attribute("soundlab:shell").get::<bool>()? {
                r.shell = v
            }
            if let Some(v) = prim.attribute("soundlab:sealed").get::<bool>()? {
                r.sealed = v
            }
            if let Some(v) = prim.attribute("soundlab:creaseN").get::<f64>()? {
                r.crease_n = v;
            } else if !r.shell {
                r.crease_n = 0.;
            }
            if let Some(v) = prim.attribute("soundlab:detail").get::<bool>()? {
                r.detail = v
            }
            r.mesh()
                .map_err(anyhow::Error::msg)
                .with_context(|| format!("Mesh {path}"))?;
            Ok(r)
        };
        let mut extract = extract;
        recipes.push(Entry {
            path: path.to_string(),
            outcome: extract().map_err(|e| format!("{path}: {e:#}")),
        });
    }
    ensure!(
        stage.composition_errors().is_empty(),
        "Flatten referenced USD layers before importing"
    );
    ensure!(!recipes.is_empty(), "No static Mesh prims found");
    Ok(recipes)
}

pub fn write(r: &Recipe) -> Result<String> {
    let tris = r.mesh().map_err(anyhow::Error::msg)?;
    let mut name = r
        .name
        .replace(|c: char| !c.is_ascii_alphanumeric() && c != '_', "_");
    if name.starts_with(|c: char| c.is_ascii_digit()) {
        name.insert(0, '_')
    }
    let [x, y, z] = r.point;
    let mut out = format!(
        r#"#usda 1.0
(
    defaultPrim = "{name}"
    metersPerUnit = 0.001
    upAxis = "Y"
)
def Mesh "{name}"
{{
    uniform token subdivisionScheme = "none"
    custom string soundlab:material = "{}"
    custom double soundlab:wallMm = {}
    custom double3 soundlab:point = ({x}, {y}, {z})
    custom double soundlab:speed = {}
    custom string soundlab:striker = "{}"
    custom bool soundlab:detail = {}
    custom bool soundlab:shell = {}
    custom double soundlab:creaseN = {}
    custom bool soundlab:sealed = {}
"#,
        r.material,
        r.wall_mm,
        r.speed,
        if r.partner.is_some() {
            "rod"
        } else {
            &r.striker
        },
        r.detail,
        r.shell,
        r.crease_n,
        r.sealed
    );
    if let Some(skin) = &r.facing {
        writeln!(
            out,
            "    custom string soundlab:skinMaterial = {:?}\n    custom double soundlab:skinMm = {}",
            skin.material, skin.thickness_mm
        )?;
    }
    for (tool, params) in &r.contacts {
        for (key, value) in params {
            writeln!(
                out,
                "    custom double soundlab:contact:{tool}:{key} = {value}"
            )?;
        }
    }
    if let Some([x, y, z]) = r.receiver {
        writeln!(
            out,
            "    custom double3 soundlab:receiver = ({x}, {y}, {z})"
        )?;
    }
    if let Some(p) = &r.properties {
        writeln!(out, "    custom double soundlab:youngGPa = {}", p.young_gpa)?;
        writeln!(
            out,
            "    custom double soundlab:densityKgM3 = {}",
            p.density_kg_m3
        )?;
        writeln!(out, "    custom double soundlab:loss = {}", p.loss)?;
    }
    out.push_str("    point3f[] points = [");
    for (i, p) in tris.as_chunks::<3>().0.iter().enumerate() {
        if i > 0 {
            out.push_str(", ")
        }
        write!(
            out,
            "({}, {}, {})",
            p[0] * r.size_mm,
            p[1] * r.size_mm,
            p[2] * r.size_mm
        )?;
    }
    out.push_str("]\n    int[] faceVertexCounts = [");
    out.push_str(&vec!["3"; tris.len() / 9].join(", "));
    out.push_str("]\n    int[] faceVertexIndices = [");
    for i in 0..tris.len() / 3 {
        if i > 0 {
            out.push_str(", ")
        }
        write!(out, "{i}")?;
    }
    out.push_str("]\n}\n");
    Ok(out)
}
