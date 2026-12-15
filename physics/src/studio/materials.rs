//! Data-only material library. Native tools take one snapshot at startup so a
//! cached solve and a later strike always see the same physical properties.
use super::{CONTROLS, ContactEdits, MATERIALS, Properties};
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

pub mod solver;

const FORMAT: &str = "shaker-material-1";
const LIMIT: u64 = 16384;
const PROPERTY_FORMAT: &str = "shaker-property-1";
static INSTALLED: OnceLock<Library> = OnceLock::new();

#[derive(Default)]
struct Library {
    solvers: BTreeMap<String, solver::Solver>,
    properties: BTreeMap<String, Property>,
    materials: BTreeMap<String, Definition>,
    defaults: BTreeMap<String, ContactEdits>,
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
struct Property {
    #[serde(rename = "type")]
    format: String,
    id: String,
    description: String,
    unit: String,
    min: f64,
    max: f64,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    bindings: BTreeMap<String, String>,
}

impl Property {
    fn validate(&self) -> Result<()> {
        ensure!(self.format == PROPERTY_FORMAT, "Expected {PROPERTY_FORMAT}");
        validate_id(&self.id)?;
        ensure!(
            !self.description.trim().is_empty()
                && self.description.len() <= 512
                && self.unit.len() <= 32
                && !self
                    .description
                    .chars()
                    .chain(self.unit.chars())
                    .any(char::is_control),
            "Use a single-line description and unit"
        );
        ensure!(self.min < self.max, "Property min must be below max");
        for (tool, key) in &self.bindings {
            let control = CONTROLS
                .iter()
                .find(|(name, _)| *name == tool)
                .and_then(|(_, params)| params.iter().find(|p| p.key == key))
                .with_context(|| format!("Unknown binding {tool}.{key}"))?;
            ensure!(
                control.key != "seed",
                "Random seeds are not physical properties"
            );
            ensure!(
                control.unit == self.unit && self.min >= control.min && self.max <= control.max,
                "{tool}.{key} requires {}–{} {}",
                control.min,
                control.max,
                control.unit
            );
        }
        Ok(())
    }
}

impl Library {
    fn resolve_defaults(&self, def: &Definition) -> Result<ContactEdits> {
        let mut defaults = ContactEdits::new();
        for (id, &value) in &def.properties {
            let property = self
                .properties
                .get(id)
                .with_context(|| format!("Unknown property {id}. Install its definition first"))?;
            ensure!(
                (property.min..=property.max).contains(&value),
                "{id} must be {}–{} {}",
                property.min,
                property.max,
                property.unit
            );
            for (tool, key) in &property.bindings {
                let previous = defaults
                    .entry(tool.clone())
                    .or_default()
                    .insert(key.clone(), value);
                ensure!(previous.is_none(), "Multiple properties bind {tool}.{key}");
            }
        }
        for (action, id) in &def.solvers {
            ensure!(
                matches!(action.as_str(), "scrape" | "rub"),
                "Unsupported sliding solver action {action}"
            );
            let solver = self
                .solvers
                .get(id)
                .with_context(|| format!("Install solver {id} first"))?;
            solver.validate(def, self)?;
        }
        Ok(defaults)
    }
}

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
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    properties: BTreeMap<String, f64>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    solvers: BTreeMap<String, String>,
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
            properties: BTreeMap::new(),
            solvers: BTreeMap::new(),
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
        validate_id(id)?;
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

fn validate_id(id: &str) -> Result<()> {
    ensure!(
        (1..=64).contains(&id.len())
            && id.as_bytes()[0].is_ascii_lowercase()
            && id
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'),
        "Use a lowercase ID starting with a letter, up to 64 letters, digits or hyphens"
    );
    Ok(())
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

fn read(path: &Path) -> Result<Vec<u8>> {
    ensure!(
        path.symlink_metadata()?.is_file(),
        "Expected a regular JSON file"
    );
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= LIMIT, "Material exceeds 16 KiB");
    Ok(bytes)
}

fn read_property(bytes: &[u8]) -> Result<Property> {
    let property: Property = serde_json::from_slice(bytes)?;
    property.validate()?;
    Ok(property)
}

fn read_material(path: &Path, bytes: &[u8]) -> Result<Definition> {
    let def = if let Ok(old) = serde_json::from_slice::<Shelf>(bytes) {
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
        serde_json::from_slice::<Definition>(bytes)?
    };
    def.validate()?;
    Ok(def)
}

fn read_folder(dir: &Path, mut add: impl FnMut(&Path, &[u8]) -> Result<String>) -> Result<()> {
    if !dir.try_exists()? {
        return Ok(());
    }
    for entry in fs::read_dir(dir).with_context(|| dir.display().to_string())? {
        let path = entry?.path();
        if path.extension().is_none_or(|ext| ext != "json") {
            continue;
        }
        let id = read(&path)
            .and_then(|bytes| add(&path, &bytes))
            .with_context(|| path.display().to_string())?;
        ensure!(
            path.file_stem() == Some(id.as_ref()),
            "{} must be named {id}.json",
            path.display()
        );
    }
    Ok(())
}

pub fn load() -> Result<()> {
    let dir = directory()?;
    let mut library = Library::default();
    read_folder(&dir.join("solvers"), |_, bytes| {
        let solver = solver::Solver::parse(bytes)?;
        let id = solver.id().to_owned();
        library.solvers.insert(id.clone(), solver);
        Ok(id)
    })?;
    read_folder(&dir.join("properties"), |_, bytes| {
        let p = read_property(bytes)?;
        let id = p.id.clone();
        library.properties.insert(id.clone(), p);
        Ok(id)
    })?;
    read_folder(&dir, |path, bytes| {
        let def = read_material(path, bytes)?;
        let defaults = library.resolve_defaults(&def)?;
        let id = def.id.clone();
        if !defaults.is_empty() {
            library.defaults.insert(id.clone(), defaults);
        }
        library.materials.insert(id.clone(), def);
        Ok(id)
    })?;
    INSTALLED
        .set(library)
        .map_err(|_| anyhow::anyhow!("Library already loaded"))
}

pub(crate) fn custom(id: &str) -> Option<Material> {
    INSTALLED.get()?.materials.get(id).map(Definition::resolve)
}

pub fn property(material: &str, id: &str) -> Option<f64> {
    INSTALLED
        .get()?
        .materials
        .get(material)?
        .properties
        .get(id)
        .copied()
}

pub(super) fn setting(material: &str, tool: &str, key: &str) -> Option<f64> {
    defaults()?.get(material)?.get(tool)?.get(key).copied()
}

pub fn defaults() -> Option<&'static BTreeMap<String, ContactEdits>> {
    INSTALLED.get().map(|lib| &lib.defaults)
}

pub fn catalog() -> serde_json::Value {
    let Some(lib) = INSTALLED.get() else {
        return serde_json::json!({});
    };
    let values: BTreeMap<_, _> = lib
        .materials
        .iter()
        .filter(|(_, def)| !def.properties.is_empty())
        .map(|(id, def)| (id, &def.properties))
        .collect();
    serde_json::json!({"definitions":lib.properties,"values":values})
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
                .flat_map(|m| m.materials.keys().map(String::as_str)),
        )
        .collect()
}

pub fn command(args: &[String]) -> Result<()> {
    let library = INSTALLED.get().context("Load materials first")?;
    match args {
        [cmd] if cmd == "properties" => println!("{}", serde_json::to_string_pretty(&catalog())?),
        [cmd] if cmd == "list" => {
            println!("{}", directory()?.display());
            for id in names() {
                println!("{id}");
            }
        }
        [cmd, id] if cmd == "show" => {
            if let Some(d) = INSTALLED.get().and_then(|m| m.materials.get(id)) {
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
            let file = Path::new(file);
            let bytes = read(file)?;
            let mut dir = directory()?;
            let (id, data) = if serde_json::from_slice::<serde_json::Value>(&bytes)?["type"]
                == PROPERTY_FORMAT
            {
                let def = read_property(&bytes)?;
                dir.push("properties");
                (def.id.clone(), serde_json::to_vec_pretty(&def)?)
            } else {
                let def = read_material(file, &bytes)?;
                library.resolve_defaults(&def)?;
                (def.id.clone(), serde_json::to_vec_pretty(&def)?)
            };
            ensure!(data.len() as u64 <= LIMIT, "Formatted file exceeds 16 KiB");
            if cmd == "check" {
                println!("{}", String::from_utf8(data)?);
                return Ok(());
            }
            install(&dir, &id, &data)?;
        }
        _ => {
            bail!("Usage: studio materials list | properties | show ID | check FILE | install FILE")
        }
    }
    Ok(())
}

fn install(dir: &Path, id: &str, data: &[u8]) -> Result<()> {
    fs::create_dir_all(dir)?;
    let path = dir.join(format!("{id}.json"));
    // Publish only complete files, without replacing another install.
    let tmp = dir.join(format!(".{}.{}.tmp", id, std::process::id()));
    let mut out = fs::File::create_new(&tmp)?;
    let result = (|| -> Result<()> {
        out.write_all(data)?;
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
        id,
        dir.display()
    );
    Ok(())
}
