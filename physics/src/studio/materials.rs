//! Data-only material library. Native tools take one snapshot at startup so a
//! cached solve and a later strike always see the same physical properties.
use super::{MATERIALS, Properties};
use crate::material::{self, Material};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    env, fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::OnceLock,
};

const FORMAT: &str = "shaker-material-1";
const LIMIT: u64 = 16384;
static INSTALLED: OnceLock<BTreeMap<String, Definition>> = OnceLock::new();

#[derive(Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
struct Definition {
    #[serde(rename = "type")]
    format: String,
    id: String,
    young_gpa: f64,
    density_kg_m3: f64,
    loss: f64,
    poisson: f64,
    contact_young_gpa: f64,
    restitution: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    license: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Shelf {
    #[serde(rename = "type")]
    format: String,
    label: Option<String>,
    material: String,
    properties: Properties,
}

impl Definition {
    fn from_material(id: &str, m: Material) -> Self {
        Self {
            format: FORMAT.into(),
            id: id.into(),
            young_gpa: m.young / 1e9,
            density_kg_m3: m.density,
            loss: m.loss,
            poisson: m.poisson,
            contact_young_gpa: m.contact_young / 1e9,
            restitution: m.restitution,
            label: None,
            author: None,
            license: None,
            source: None,
        }
    }

    fn resolve(&self) -> Material {
        Material {
            young: self.young_gpa * 1e9,
            density: self.density_kg_m3,
            loss: self.loss,
            poisson: self.poisson,
            contact_young: self.contact_young_gpa * 1e9,
            restitution: self.restitution,
        }
    }

    fn validate(&self) -> Result<()> {
        ensure!(self.format == FORMAT, "Expected {FORMAT}");
        let id = &self.id;
        ensure!(
            (1..=64).contains(&id.len())
                && id.as_bytes()[0].is_ascii_lowercase()
                && id
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'),
            "Use a lowercase ID starting with a letter, up to 64 letters, digits or hyphens"
        );
        ensure!(
            material::builtin(id).is_none() && id != "aluminum",
            "Reserved material ID {id}"
        );
        Properties {
            young_gpa: self.young_gpa,
            density_kg_m3: self.density_kg_m3,
            loss: self.loss,
        }
        .validate()
        .map_err(anyhow::Error::msg)?;
        ensure!(
            (-0.99..=0.499).contains(&self.poisson),
            "Poisson ratio outside -0.99–0.499"
        );
        ensure!(
            (0.0001..=2000.).contains(&self.contact_young_gpa),
            "Contact stiffness outside 0.0001–2000 GPa"
        );
        ensure!(
            (0.0..=1.).contains(&self.restitution),
            "Restitution outside 0–1"
        );
        for s in [&self.label, &self.source, &self.license, &self.author]
            .into_iter()
            .flatten()
        {
            ensure!(
                s.len() <= 512 && !s.chars().any(char::is_control),
                "Use single-line metadata up to 512 bytes"
            );
        }
        Ok(())
    }
}

fn directory() -> Result<PathBuf> {
    for (key, suffix) in [
        ("SHAKER_MATERIALS", ""),
        ("XDG_DATA_HOME", "shaker/materials"),
        ("HOME", ".local/share/shaker/materials"),
        ("APPDATA", "Shaker/materials"),
    ] {
        if let Some(path) = env::var_os(key).filter(|s| !s.is_empty()) {
            let dir = PathBuf::from(path).join(suffix);
            ensure!(dir.is_absolute(), "{key} must be an absolute path");
            return Ok(dir);
        }
    }
    bail!("Set SHAKER_MATERIALS to an absolute directory")
}

fn read(path: &Path) -> Result<Definition> {
    ensure!(
        path.symlink_metadata()?.is_file(),
        "Expected a regular JSON file"
    );
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= LIMIT, "Material exceeds 16 KiB");
    let def = if let Ok(old) = serde_json::from_slice::<Shelf>(&bytes) {
        ensure!(
            old.format == "soundlab-material-1",
            "Unknown material format"
        );
        let base = material::named(&old.material).context("Unknown Studio base material")?;
        let label = old
            .label
            .as_deref()
            .unwrap_or_else(|| path.file_stem().and_then(|s| s.to_str()).unwrap_or(""));
        let id = label
            .split(|ch: char| !ch.is_ascii_alphanumeric())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("-")
            .to_ascii_lowercase();
        Definition {
            label: old.label,
            young_gpa: old.properties.young_gpa,
            density_kg_m3: old.properties.density_kg_m3,
            loss: old.properties.loss,
            ..Definition::from_material(&id, base)
        }
    } else {
        serde_json::from_slice::<Definition>(&bytes)?
    };
    def.validate()?;
    Ok(def)
}

pub fn load() -> Result<()> {
    let dir = directory()?;
    let mut entries = BTreeMap::new();
    if dir.try_exists()? {
        for entry in fs::read_dir(&dir).with_context(|| dir.display().to_string())? {
            let path = entry?.path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let def = read(&path).with_context(|| path.display().to_string())?;
            ensure!(
                path.file_stem() == Some(def.id.as_ref()),
                "{} must be named {}.json",
                path.display(),
                def.id
            );
            entries.insert(def.id.clone(), def);
        }
    }
    INSTALLED
        .set(entries)
        .map_err(|_| anyhow::anyhow!("Library already loaded"))
}

pub(crate) fn custom(id: &str) -> Option<Material> {
    INSTALLED.get()?.get(id).map(Definition::resolve)
}

pub(super) fn contains(id: &str) -> bool {
    MATERIALS.contains(&id) || custom(id).is_some()
}

pub fn names() -> Vec<&'static str> {
    MATERIALS
        .into_iter()
        .chain(
            INSTALLED
                .get()
                .into_iter()
                .flat_map(|m| m.keys().map(String::as_str)),
        )
        .collect()
}

pub fn command(args: &[String]) -> Result<()> {
    match args {
        [cmd] if cmd == "list" => {
            println!("{}", directory()?.display());
            for id in names() {
                println!("{id}");
            }
        }
        [cmd, id] if cmd == "show" => {
            if let Some(d) = INSTALLED.get().and_then(|m| m.get(id)) {
                println!("{}", serde_json::to_string_pretty(d)?);
            } else {
                let m = material::builtin(id).context("Unknown material")?;
                println!(
                    "{}",
                    serde_json::to_string_pretty(&Definition::from_material(id, m))?
                );
            }
        }
        [cmd, file] if cmd == "check" || cmd == "install" => {
            let def = read(Path::new(file))?;
            let data = serde_json::to_vec_pretty(&def)?;
            if cmd == "check" {
                println!("{}", String::from_utf8(data)?);
                return Ok(());
            }
            let dir = directory()?;
            fs::create_dir_all(&dir)?;
            let path = dir.join(format!("{}.json", def.id));
            // Publish only complete files, without replacing another install.
            let tmp = dir.join(format!(".{}.{}.tmp", def.id, std::process::id()));
            let mut out = fs::File::create_new(&tmp)?;
            let result = (|| -> Result<()> {
                out.write_all(&data)?;
                out.sync_all()?;
                drop(out);
                fs::hard_link(&tmp, &path).with_context(|| {
                    format!(
                        "Cannot install {} without overwriting an existing file",
                        path.display()
                    )
                })?;
                Ok(())
            })();
            fs::remove_file(tmp)?;
            result?;
            println!(
                "Installed {} in {}. Restart any open Studio or MCP server.",
                def.id,
                dir.display()
            );
        }
        _ => bail!("Usage: studio materials list | show ID | check FILE | install FILE"),
    }
    Ok(())
}
