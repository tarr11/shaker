//! Isolated force generators. Only render() instantiates guest code.
use super::*;
use crate::render::{Contact, RATE};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use wasmi::{Config, EnforcedLimits, Engine, Linker, Module, Store, StoreLimitsBuilder, ValType};

const ABI: &str = "shaker-sliding-force-1";
const FUEL: u64 = 24_000_000;
const MAX_FORCE_N: f64 = 1000.;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Input {
    property: String,
    unit: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Package {
    #[serde(rename = "type")]
    abi: String,
    id: String,
    inputs: Vec<Input>,
    wasm_base64: String,
}

pub(super) struct Solver {
    package: Package,
    module: Module,
}

impl Solver {
    pub(super) fn parse(bytes: &[u8]) -> Result<Self> {
        let package: Package = serde_json::from_slice(bytes)?;
        ensure!(package.abi == ABI, "Expected {ABI}");
        validate_id(&package.id)?;
        ensure!(package.inputs.len() <= 32, "Maximum 32 property inputs");
        for input in &package.inputs {
            validate_id(&input.property)?;
            ensure!(
                input.unit.len() <= 32 && !input.unit.chars().any(char::is_control),
                "Invalid input unit"
            );
        }
        let mut config = Config::default();
        config
            .consume_fuel(true)
            .wasm_multi_memory(false)
            .set_max_recursion_depth(64)
            .set_max_stack_height(65536)
            .enforced_limits(EnforcedLimits::strict());
        let engine = Engine::new(&config);
        let bytes = STANDARD.decode(&package.wasm_base64)?;
        let module = Module::new(&engine, &bytes)?;
        ensure!(
            module.imports().next().is_none(),
            "Solver imports are forbidden"
        );
        use ValType::{F64, I32};
        for (name, params, results) in [
            ("shaker_input", &[I32, F64][..], &[][..]),
            ("shaker_force", &[I32][..], &[F64][..]),
        ] {
            let export = module
                .get_export(name)
                .with_context(|| format!("Missing {name}"))?;
            ensure!(
                export
                    .func()
                    .is_some_and(|f| f.params() == params && f.results() == results),
                "Wrong signature for {name}"
            );
        }
        Ok(Self { package, module })
    }

    pub(super) fn id(&self) -> &str {
        &self.package.id
    }

    pub(super) fn validate(&self, def: &Definition, library: &Library) -> Result<()> {
        for input in &self.package.inputs {
            let key = &input.property;
            ensure!(
                def.properties.contains_key(key),
                "Solver {} needs property {key}",
                self.id()
            );
            ensure!(
                library
                    .properties
                    .get(key)
                    .is_some_and(|p| p.unit == input.unit),
                "Solver {} expects {key} in {}",
                self.id(),
                input.unit
            );
        }
        Ok(())
    }

    fn render(&self, r: &super::super::Recipe, at: Contact, samples: usize) -> Result<Vec<f64>> {
        let limits = StoreLimitsBuilder::new()
            .instances(1)
            .memories(1)
            .memory_size(2 * 1024 * 1024)
            .tables(1)
            .table_elements(1024)
            .trap_on_grow_failure(true)
            .build();
        let engine = self.module.engine();
        let mut store = Store::new(engine, limits);
        store.limiter(|limits| limits);
        store.set_fuel(FUEL)?;
        let instance = Linker::new(engine).instantiate_and_start(&mut store, &self.module)?;
        let input = instance.get_typed_func::<(i32, f64), ()>(&store, "shaker_input")?;
        let force = instance.get_typed_func::<i32, f64>(&store, "shaker_force")?;
        let body = at.body;
        let m = body.material;
        let node = at.node * 3;
        let values = [
            RATE,
            samples as f64,
            r.speed,
            r.setting("load_n"),
            r.setting("friction"),
            r.setting("grain_mm") * 1e-3,
            r.setting("roughness_um") * 1e-6,
            r.setting("seed"),
            m.young,
            m.density,
            m.poisson,
            m.loss,
            m.contact_young,
            m.restitution,
            body.mass,
            body.nodes[node],
            body.nodes[node + 1],
            body.nodes[node + 2],
            (r.striker == "scrape") as u8 as f64,
        ];
        for (index, value) in values.into_iter().enumerate() {
            input.call(&mut store, (index as i32, value))?;
        }
        for (i, custom) in self.package.inputs.iter().enumerate() {
            let value = property(&r.material, &custom.property).context("Missing solver input")?;
            input.call(&mut store, (32 + i as i32, value))?;
        }
        let mut out = Vec::with_capacity(samples);
        for i in 0..samples {
            let value = force.call(&mut store, i as i32)?;
            ensure!(
                (0.0..=MAX_FORCE_N).contains(&value),
                "Invalid force at sample {i}. Expected 0–{MAX_FORCE_N} N"
            );
            out.push(value);
        }
        Ok(out)
    }
}

pub(crate) fn run(
    r: &super::super::Recipe,
    at: Contact,
    samples: usize,
) -> Result<Option<(&'static str, Vec<f64>)>> {
    let Some(lib) = INSTALLED.get() else {
        return Ok(None);
    };
    let Some(id) = lib
        .materials
        .get(&r.material)
        .and_then(|m| m.solvers.get(&r.striker))
    else {
        return Ok(None);
    };
    let solver = lib.solvers.get(id).context("Missing solver")?;
    Ok(Some((
        solver.id(),
        solver
            .render(r, at, samples)
            .with_context(|| format!("Solver {id} failed"))?,
    )))
}

pub fn catalog() -> serde_json::Value {
    let Some(lib) = INSTALLED.get() else {
        return serde_json::json!({});
    };
    let definitions: BTreeMap<_, _> = lib
        .solvers
        .iter()
        .map(|(id, s)| {
            (
                id,
                serde_json::json!({"type":ABI,"inputs":s.package.inputs}),
            )
        })
        .collect();
    let assignments: BTreeMap<_, _> = lib
        .materials
        .iter()
        .filter(|(_, m)| !m.solvers.is_empty())
        .map(|(id, m)| (id, &m.solvers))
        .collect();
    serde_json::json!({"definitions":definitions,"assignments":assignments})
}

pub fn command(args: &[String]) -> Result<()> {
    match args {
        [cmd] if cmd == "list" => println!("{}", serde_json::to_string_pretty(&catalog())?),
        [cmd, path] if cmd == "check" || cmd == "install" => {
            let bytes = read(Path::new(path))?;
            let solver = Solver::parse(&bytes)?;
            if cmd == "install" {
                install(&directory()?.join("solvers"), solver.id(), &bytes)?;
            } else {
                println!("Validated {} ({ABI}), no code executed", solver.id());
            }
        }
        _ => bail!("Usage: studio solvers list | check FILE | install FILE"),
    }
    Ok(())
}
