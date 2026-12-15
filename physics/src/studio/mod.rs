//! Stable, self-contained recipes shared by the local authoring page and offline exporter.
mod contact;
pub use contact::{CONTROLS, ContactEdits};
mod diagnostics;
mod export;
mod fit;
pub mod gltf;
mod inspect;
pub use fit::{Measurement, Properties};
mod library;
pub mod materials;
mod prepare;
pub use prepare::Check;
mod doublet;
mod gait;
mod rattle;
mod tread;
pub mod words;
use crate::{
    eigen::Options,
    material, obj,
    render::{self, AIR, Object, Strike, Striker},
    solid::solid_modes,
    voxel::{Fill, Voxels},
};
pub use library::library;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::VecDeque, sync::Arc, time::Instant};

#[derive(Clone, Deserialize, Serialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Facing {
    pub material: String,
    pub thickness_mm: f64,
}

#[derive(Clone, Deserialize, Serialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Recipe {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub facing: Option<Facing>,
    pub version: u32,
    pub name: String,
    pub obj: String,
    pub material: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub properties: Option<Properties>,
    /// Longest side of the source bounding box, before wall thickening.
    pub size_mm: f64,
    /// Optional target XYZ spans as fractions of the longest side.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub proportions: Option<[f64; 3]>,
    /// Zero means use the existing volume.
    pub wall_mm: f64,
    /// Centred coordinates in units of the longest side.
    pub point: [f64; 3],
    /// Unit vector from the centre toward the preview microphone. The
    /// standard receiver is always used for dry game banks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub receiver: Option<[f64; 3]>,
    pub striker: String,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub contacts: ContactEdits,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub partner: Option<Box<Recipe>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub room: Option<crate::room::Room>,
    pub speed: f64,
    pub detail: bool,
    #[serde(default)]
    pub shell: bool,
    /// Rotational spring stiffness per metre of crease. Zero welds the edges.
    #[serde(default)]
    pub crease_n: f64,
    #[serde(default)]
    pub sealed: bool,
}

pub const MATERIALS: [&str; 12] = [
    "ceramic",
    "glass",
    "steel",
    "aluminium",
    "oak",
    "pine",
    "plastic",
    "concrete",
    "cardboard",
    "rubber",
    "diamond",
    "brass",
];
pub const STRIKERS: [&str; 4] = ["mallet", "knuckle", "rod", "floor"];

pub fn striker(name: &str) -> Result<Striker, String> {
    let material = match name {
        "mallet" => "rubber",
        "knuckle" => "knuckle",
        "rod" => "steel",
        "peg" => "oak",
        "floor" => "concrete",
        _ => return Err(format!("Unknown contact '{name}'")),
    };
    Ok(Striker {
        material: material::named(material).unwrap(),
        radius: contact::default_value(name, "radius_mm") / 1000.,
        mass: if name == "floor" {
            f64::INFINITY
        } else {
            contact::default_value(name, "mass_g") / 1000.
        },
    })
}

impl Recipe {
    pub fn validate(&self) -> Result<(), String> {
        self.validate_contacts()?;
        if let Some(room) = &self.room {
            room.validate()?;
        }
        if self.version != 1 {
            return Err("Expected a Soundlab version 1 recipe".into());
        }
        if self.name.trim().is_empty() || self.name.len() > 160 {
            return Err("Give the object a short name".into());
        }
        if !(20.0..=2000.).contains(&self.size_mm) {
            return Err("Longest side must be 20–2000 mm".into());
        }
        if let Some(p) = self.proportions {
            if p.into_iter().fold(0., f64::max) != 1. || !p.iter().all(|v| (0.0..=1.0).contains(v))
            {
                return Err("Check the XYZ proportions. The longest axis must equal one.".into());
            }
        }
        if !(0.0..=self.size_mm * 0.3).contains(&self.wall_mm) {
            return Err("Wall must be 0–30% of the longest side".into());
        }
        if let Some(skin) = &self.facing {
            if !self.shell || !materials::contains(&skin.material) {
                return Err("Choose a thin shell and a known facing material.".into());
            }
            if !(skin.thickness_mm >= 0.01 && self.wall_mm - 2. * skin.thickness_mm >= 0.05 - 1e-9)
            {
                return Err(
                    "Use at least 0.01 mm per skin and leave at least 0.05 mm for the core.".into(),
                );
            }
        }
        if self.sealed && !self.shell {
            return Err("Trapped air requires thin shell mode.".into());
        }
        if self.crease_n != 0. && (!self.shell || !(0.0001..=100000.).contains(&self.crease_n)) {
            return Err(
                "Use thin shell with crease stiffness of 0.0001–100000 N, or zero for welded"
                    .into(),
            );
        }
        if self.shell && self.wall_mm < 0.05 {
            return Err("Shell mode requires a wall of at least 0.05 mm".into());
        }
        if !(0.05..=4.).contains(&self.speed) {
            return Err("Speed must be 0.05–4 m/s".into());
        }
        if let Some(v) = self.receiver {
            let length_squared = v.iter().map(|a| a * a).sum::<f64>();
            if !(0.999999..=1.000001).contains(&length_squared) {
                return Err("Specify a unit vector for the microphone".into());
            }
        }
        if !self.point.iter().all(|x| (-0.51..=0.51).contains(x)) {
            return Err("Hit point is outside the object bounds".into());
        }
        self.substance()?;
        if !materials::contains(&self.material) {
            return Err("Unknown material".into());
        }
        match (&*self.striker, &self.partner) {
            ("pair", Some(p)) if p.partner.is_none() => p.validate()?,
            ("pair", _) | (_, Some(_)) => return Err("Pair needs exactly one second object".into()),
            ("gait" | "step" | "latch" | "drop" | "rattle" | "scrape" | "rub" | "roll", None) => {}
            (name, None) => {
                striker(name)?;
            }
        }
        Ok(())
    }

    pub fn mesh(&self) -> Result<Vec<f64>, String> {
        self.validate()?;
        let mut tris = obj::read_triangles(&self.obj)?;
        if tris.is_empty() || tris.len() > 9 * 150_000 {
            return Err("Use an OBJ with 1–150,000 triangles".into());
        }
        let mut lo = [f64::INFINITY; 3];
        let mut hi = [f64::NEG_INFINITY; 3];
        for (i, &v) in tris.iter().enumerate() {
            lo[i % 3] = lo[i % 3].min(v);
            hi[i % 3] = hi[i % 3].max(v)
        }
        let span = (0..3).map(|k| hi[k] - lo[k]).fold(0., f64::max);
        if !span.is_normal() || span < 1e-12 || span > 1e12 {
            return Err("Check the scale of the mesh".into());
        }
        let source: [f64; 3] = std::array::from_fn(|i| (hi[i] - lo[i]) / span);
        let target = self.proportions.unwrap_or(source);
        for i in 0..3 {
            if (source[i] == 0.) != (target[i] == 0.) {
                return Err("A flat surface must stay flat. Give it thickness with Wall.".into());
            }
        }
        for (i, v) in tris.iter_mut().enumerate() {
            let k = i % 3;
            *v = (*v - lo[k]) / span - 0.5 * source[k];
            if target[k] != source[k] {
                *v *= target[k] / source[k];
            }
        }
        Ok(tris)
    }

    /// Resize in local object axes. Keep the strike attached to the same
    /// position on the surface and leave the embedded source OBJ intact.
    /// None restores the source proportions at the current overall scale.
    pub fn reshape(&self, dims: Option<[Option<f64>; 3]>) -> Result<Self, String> {
        let mut result = self.clone();
        result.proportions = None;
        let mut source = [0_f64; 3];
        for (i, v) in result.mesh()?.iter().enumerate() {
            source[i % 3] = source[i % 3].max(2. * v.abs());
        }
        let old = self.proportions.unwrap_or(source);
        if let Some(request) = dims {
            let mm: [f64; 3] = std::array::from_fn(|i| request[i].unwrap_or(old[i] * self.size_mm));
            for i in 0..3 {
                if source[i] == 0. && mm[i] != 0. {
                    return Err("Use Wall to thicken a flat sheet.".into());
                }
                if source[i] > 0. && !(0.01..=2000.).contains(&mm[i]) && request[i].is_some() {
                    return Err("Use 0.01–2000 mm on each non-flat axis.".into());
                }
            }
            result.size_mm = mm.into_iter().fold(0., f64::max);
            result.proportions = Some(mm.map(|v| v / result.size_mm));
        }
        let new = result.proportions.unwrap_or(source);
        for i in 0..3 {
            if old[i] > 0. {
                result.point[i] = (self.point[i] / old[i]).clamp(-0.5, 0.5) * new[i];
            }
        }
        result.validate()?;
        Ok(result)
    }

    fn same_grid(&self, b: &Self) -> bool {
        self.proportions == b.proportions
            && self.size_mm == b.size_mm
            && self.wall_mm == b.wall_mm
            && self.detail == b.detail
            && self.shell == b.shell
            && self.obj == b.obj
    }
    fn same_body(&self, b: &Self) -> bool {
        self.facing == b.facing
            && self.sealed == b.sealed
            && self.crease_n == b.crease_n
            && self.material == b.material
            && self.properties == b.properties
            && self.same_grid(b)
    }
}

enum Geometry {
    Volume { vox: Voxels, warnings: Vec<String> },
    Sheet(crate::shell::Shell),
}
pub struct Body {
    geometry: Arc<Geometry>,
    recipe: Recipe,
    object: Object,
    cube: f64,
    cells: usize,
    elapsed: f64,
    limited: bool,
    warnings: Vec<String>,
}

/// Only reusable physics is cached. Keep no audio or user collection on disk.
/// Size estimates include shared geometry for every owner, conservatively.
#[derive(Default)]
pub struct Studio {
    cache: VecDeque<Arc<Body>>,
}
impl Studio {
    pub fn prepare(&mut self, r: &Recipe) -> Result<Arc<Body>, String> {
        r.validate()?;
        if let Some(i) = self.cache.iter().position(|b| b.recipe.same_body(r)) {
            let body = self.cache.remove(i).unwrap();
            self.cache.push_front(body.clone());
            return Ok(body);
        }
        let geometry = self
            .cache
            .iter()
            .find(|b| b.recipe.same_grid(r))
            .map(|b| b.geometry.clone());
        let body = Arc::new(Body::solve(r, geometry)?);
        self.cache.push_front(body.clone());
        while self.cache.len() > 16
            || self.cache.iter().map(|v| v.bytes()).sum::<usize>() > 192 * 1024 * 1024
        {
            self.cache.pop_back();
        }
        Ok(body)
    }

    fn event(&mut self, r: &Recipe) -> Result<Event, String> {
        let cached = self.cache.iter().any(|b| b.recipe.same_body(r));
        let body = self.prepare(r)?;
        let second = r.partner.as_ref().map(|p| self.prepare(p)).transpose()?;
        let partner = second
            .as_ref()
            .zip(r.partner.as_ref())
            .map(|(b, p)| b.contact(p, r.receiver));
        let mut event = body.hit(r, partner)?;
        event.info["cached"] = json!(cached);
        Ok(event)
    }
    pub fn render(&mut self, r: &Recipe) -> Result<(Vec<u8>, Value), String> {
        let Event {
            mut audio,
            mut info,
            ..
        } = self.event(r)?;
        if let Some(room) = &r.room {
            audio = room.record(&audio, info["loop"] == true)?;
            let peak = audio.iter().map(|v| v.abs()).fold(0., f64::max);
            info["dry_peak_pa"] = info["peak_pa"].clone();
            info["peak_pa"] = json!(peak);
            info["peak_db"] = json!(20. * (peak / 2e-5).log10());
            info["clipped"] = json!(peak > render::FULL_SCALE_PA);
            info["seconds"] = json!(audio.len() as f64 / room.channels() as f64 / render::RATE);
            info["distance"] = json!(room.direct_distance());
        }
        let channels = r.room.as_ref().map_or(1, |room| room.channels());
        info["channels"] = json!(channels);
        Ok((render::wav24_channels(&audio, channels), info))
    }
}
struct Event {
    audio: Vec<f64>,
    stems: Option<[Vec<f64>; 2]>,
    info: Value,
}

impl Body {
    fn bytes(&self) -> usize {
        let o = &self.object;
        let grid_bytes = match &*self.geometry {
            Geometry::Volume { vox, .. } => vox.cells.capacity() * 24 + vox.fill.capacity() * 8,
            Geometry::Sheet(shell) => shell.points.capacity() * 24 + shell.quads.capacity() * 16,
        };
        self.recipe.obj.capacity()
            + o.nodes.capacity() * 8
            + o.faces.capacity() * 16
            + o.face.capacity() * std::mem::size_of::<render::Face>()
            + o.normals.capacity() * 24
            + grid_bytes
            + o.modes
                .iter()
                .map(|m| (m.shape.capacity() + m.un.capacity()) * 8)
                .sum::<usize>()
    }

    fn solve(r: &Recipe, geometry: Option<Arc<Geometry>>) -> Result<Self, String> {
        let clock = Instant::now();
        let geometry = if let Some(geometry) = geometry {
            geometry
        } else {
            let mut tris = r.mesh()?;
            let size = r.size_mm / 1000.;
            for v in &mut tris {
                *v *= size
            }
            if r.shell {
                let (steps, limit) = if r.detail { (32., 4200) } else { (16., 1400) };
                Arc::new(Geometry::Sheet(crate::shell::Shell::from_triangles(
                    &tris,
                    r.wall_mm / 1000.,
                    size / steps,
                    limit,
                )?))
            } else {
                let vox = grid(&tris, size, r.wall_mm, r.detail);
                let warnings = diagnostics::warnings(r, &tris, &vox);
                Arc::new(Geometry::Volume { vox, warnings })
            }
        };
        let mut mat = r.substance()?;
        let mut losses = Vec::new();
        let count = if r.detail { 100 } else { 40 };
        let options = Options {
            count,
            max_hz: 20000.,
            ..Default::default()
        };
        let (s, cube, cells, mut warnings) = match &*geometry {
            Geometry::Volume { vox, warnings } => {
                if vox.cells.len() < 10 {
                    return Err(
                        "Too little connected volume. Try a thicker wall or higher detail.".into(),
                    );
                }
                (
                    solid_modes(vox, &mat, &options)?,
                    vox.h,
                    vox.cells.len(),
                    warnings.clone(),
                )
            }
            Geometry::Sheet(shell) => {
                let facing = r.facing.as_ref().map(|skin| {
                    (
                        material::named(&skin.material).unwrap(),
                        skin.thickness_mm / 1000.,
                    )
                });
                let (result, modal_loss) = shell.solve_faced(&mat, &options, r.crease_n, facing)?;
                losses = modal_loss;
                if let Some((skin, t)) = facing {
                    // The outer material sets the local Hertz contact. Mass is
                    // already integrated in the solver. Use mean density for area.
                    let density =
                        mat.density + (skin.density - mat.density) * (2. * t / shell.thickness);
                    mat = material::Material { density, ..skin };
                }
                let mut warnings = vec![];
                if r.crease_n > 0. && result.unknowns == shell.points.len() * 6 {
                    warnings.push("No sharp creases found. All edges remain welded.".into());
                }
                if r.wall_mm > r.size_mm * 0.05 {
                    warnings.push("Wall may be too thick for shell theory.".into())
                }
                let pitch = (result.mass
                    / (shell.thickness * mat.density * shell.quads.len() as f64))
                    .sqrt();
                (result, pitch, shell.quads.len(), warnings)
            }
        };
        if s.modes.is_empty() {
            warnings
                .push("No resonances in the solved band. Only rigid contact is audible.".into());
        }
        let limited = s.modes.len() == count;
        let (c, m) = render::centre_of_mass(&s.nodes, &s.node_mass);
        let mut object = Object::new(
            s.nodes,
            s.faces,
            c,
            m,
            mat,
            s.modes.into_iter().map(|m| (m.hz, m.shape)).collect(),
            &AIR,
        );
        for (mode, loss) in object.modes.iter_mut().zip(losses) {
            mode.loss = loss;
        }
        if r.sealed {
            object.trap_air(&AIR)?;
            warnings.push("Uniform trapped air is an approximation for wavelengths much larger than the cavity.".into());
        }
        let mut recipe = r.clone();
        recipe.partner = None;
        recipe.room = None;
        Ok(Self {
            recipe,
            geometry: geometry.clone(),
            object,
            cube,
            cells,
            elapsed: clock.elapsed().as_secs_f64(),
            limited,
            warnings,
        })
    }
    fn contact(&self, r: &Recipe, receiver: Option<[f64; 3]>) -> render::Contact<'_> {
        let o = &self.object;
        let p = r.point.map(|v| v * r.size_mm / 1000.);
        render::Contact {
            body: o,
            node: o.nearest_surface_node(p),
            listener: std::array::from_fn(|i| {
                o.centre[i] + receiver.unwrap_or([0.36, 0.48, 0.8])[i]
            }),
        }
    }

    fn hit(&self, r: &Recipe, partner: Option<render::Contact>) -> Result<Event, String> {
        let a = self.contact(r, r.receiver);
        let o = a.body;
        let size = r.size_mm / 1000.;
        let node = a.node;
        let mut seconds = render::ring_seconds(o, 0.3, 8.);
        let mut gait_info = None;
        let mut stems = None;
        let mut times = vec![0.];
        let sliding = matches!(r.striker.as_str(), "scrape" | "rub" | "roll");
        let mut solver_id = None;
        let hit = if sliding {
            if o.modes.is_empty() {
                return Err(
                    "No audible modes for continuous contact. Try a larger or softer object."
                        .into(),
                );
            }
            times.clear();
            let samples = render::RATE as usize * 2;
            let grain = r.setting("grain_mm") / 1000.;
            let roughness = r.setting("roughness_um") / 1e6;
            let seed = r.setting("seed") as u64;
            let audio = if r.striker == "roll" {
                crate::friction::Rolling {
                    speed: r.speed,
                    radius: r.setting("diameter_mm") / 2000.,
                    roughness,
                    grain,
                    seed,
                }
                .render(a, &AIR, samples)
            } else {
                let friction = r.setting("friction");
                let force = if let Some((id, force)) =
                    materials::solver::run(r, a, samples).map_err(|e| format!("{e:#}"))?
                {
                    solver_id = Some(id);
                    force
                } else {
                    crate::friction::Sliding {
                        speed: r.speed,
                        load: r.setting("load_n"),
                        friction,
                        grain,
                        roughness,
                        seed,
                    }
                    .force(a, samples)
                };
                crate::friction::response(a, &AIR, force, friction)
            };
            render::Hit {
                audio,
                force: vec![],
                peak_force: 0.,
                contact_ms: 2000.,
            }
        } else if r.striker == "gait" {
            let (hit, metrics) = gait::render_step(a, r, seconds, &mut times);
            gait_info = Some(metrics);
            hit
        } else if matches!(r.striker.as_str(), "step" | "latch") {
            doublet::doublet(a, r, seconds, &mut times)
        } else if r.striker == "rattle" {
            rattle::rattle(
                a,
                r.speed,
                r.wall_mm / 1000.,
                r.setting("diameter_mm") / 2000.,
                seconds,
                &mut times,
            )?
        } else if let Some(b) = partner {
            seconds = seconds.max(render::ring_seconds(b.body, 0.3, 8.));
            // Nominal rounded edge, independent of the object's volume radius.
            let pair =
                render::collide(a, b, r.setting("radius_mm") / 1000., r.speed, seconds, &AIR);
            let mut hit = pair.first;
            let first = std::mem::take(&mut hit.audio);
            hit.audio = first
                .iter()
                .zip(&pair.second_audio)
                .map(|(x, y)| x + y)
                .collect();
            stems = Some([first, pair.second_audio]);
            hit
        } else {
            let drop = r.striker == "drop";
            let mut strike = Strike {
                node,
                striker: r.impact_tool()?,
                speed: r.speed,
                listener: a.listener,
                seconds,
                direction: None,
                substeps: 16,
                max_contact: 0.04,
            };
            let first = render::strike_with_rebound(o, &strike, &AIR);
            let mut hit = first.first;
            let mut speed = first.rebound;
            let mut contact = hit.contact_ms / 1000.;
            // Flight between impacts under gravity. Keep overlapping rings,
            // approximate each new collision as starting from rest internally.
            while drop && speed >= 0.05 && speed < strike.speed && times.len() < 16 {
                let t = times.last().unwrap() + contact + 2. * speed / 9.80665;
                times.push(t);
                let offset = (t * render::RATE).round() as usize;
                strike.speed = speed;
                let next = render::strike_with_rebound(o, &strike, &AIR);
                hit.audio.resize(offset + next.first.audio.len(), 0.);
                for (to, sample) in hit.audio[offset..].iter_mut().zip(next.first.audio) {
                    *to += sample
                }
                speed = next.rebound;
                contact = next.first.contact_ms / 1000.;
            }
            hit
        };
        seconds = hit.audio.len() as f64 / render::RATE;
        let peak = hit.audio.iter().map(|x| x.abs()).fold(0., f64::max);
        if !hit.audio.iter().all(|x| x.is_finite()) || peak < 1e-10 {
            return Err(
                "No usable signal at this point. Try another surface or lower speed.".into(),
            );
        }
        let point = o.nodes[3 * node..3 * node + 3]
            .iter()
            .map(|x| x / size)
            .collect::<Vec<_>>();
        let t60 = o.modes.first().map(|mode| {
            1000f64.ln() / (mode.radiation_decay + std::f64::consts::PI * mode.hz * mode.loss)
        });
        let mut info = json!({"receiver":r.receiver.unwrap_or([0.36,0.48,0.8]),"shell":r.shell,"cavity_litres":r.sealed.then_some(o.volume*1000.),"loop":sliding,"warnings":self.warnings,"first_t60":t60,"mass_kg":o.mass,"cells":self.cells,"cube_mm":self.cube*1000.,
            "solve_seconds":self.elapsed,"modes":o.modes.len(),"limited":self.limited,
            "first_hz":o.modes.first().map(|m|m.hz),"last_hz":o.modes.last().map(|m|m.hz),
            "contact_ms":hit.contact_ms,"peak_pa":peak,"peak_db":20.*(peak/2e-5).log10(),
            "clipped":peak>render::FULL_SCALE_PA,"node":point,"seconds":seconds,"impact_times":times,"partner_mass_kg":partner.map(|b|b.body.mass)});
        if let Some(id) = solver_id {
            info["solver"] = json!(id);
        }
        if let Some(metrics) = gait_info {
            info["gait"] = metrics;
        }
        Ok(Event {
            audio: hit.audio,
            info,
            stems,
        })
    }
}
pub mod usd;

fn grid(tris: &[f64], size: f64, wall_mm: f64, detail: bool) -> Voxels {
    let fill = if wall_mm == 0. {
        Fill::Enclosed
    } else {
        Fill::Thickened(wall_mm / 1000.)
    };
    let (mut steps, limit) = if detail { (36, 6500) } else { (22, 1700) };
    // Bound the sparse factorisation even for dense solids.
    loop {
        let vox = Voxels::from_surface(tris, size / steps as f64, 3, fill, 0.08);
        if vox.cells.len() <= limit {
            // A wall sampled less than once across its thickness can
            // fragment into strips. Retry within the same solve budget.
            if wall_mm > 0. && vox.discarded_fraction > 0.1 {
                let mut best = vox;
                for (n, samples, threshold) in
                    [(if detail { 48 } else { 36 }, 3, 0.08), (steps, 5, 0.03)]
                {
                    let candidate =
                        Voxels::from_surface(tris, size / n as f64, samples, fill, threshold);
                    if candidate.cells.len() <= limit
                        && candidate.discarded_fraction < best.discarded_fraction
                    {
                        best = candidate;
                    }
                    if best.discarded_fraction < 0.02 {
                        break;
                    }
                }
                break best;
            }
            break vox;
        }
        steps = steps * 9 / 10;
    }
}
