//! The same parameter definitions drive the editor, validation and SI inputs
//! to the Rust renderer. Per-contact overrides survive changing the event.
use super::{Recipe, Striker, striker};
use serde::Serialize;
use std::collections::BTreeMap;

pub type ContactEdits = BTreeMap<String, BTreeMap<String, f64>>;

#[derive(Clone, Copy, Serialize)]
pub struct Parameter {
    pub key: &'static str,
    pub label: &'static str,
    pub unit: &'static str,
    pub default: f64,
    pub min: f64,
    pub max: f64,
}

const fn parameter(
    key: &'static str,
    label: &'static str,
    unit: &'static str,
    default: f64,
    min: f64,
    max: f64,
) -> Parameter {
    Parameter {
        key,
        label,
        unit,
        default,
        min,
        max,
    }
}
const fn radius(mm: f64) -> Parameter {
    parameter("radius_mm", "Contact radius", "mm", mm, 1., 100.)
}
const fn mass(g: f64) -> Parameter {
    parameter("mass_g", "Striker mass", "g", g, 5., 2000.)
}
const fn load(n: f64) -> Parameter {
    parameter("load_n", "Normal load", "N", n, 0.05, 30.)
}
const fn grain(mm: f64) -> Parameter {
    parameter("grain_mm", "Grain spacing", "mm", mm, 0.1, 10.)
}
const fn rough(um: f64) -> Parameter {
    parameter("roughness_um", "RMS roughness", "µm", um, 0.1, 100.)
}
const fn friction(mu: f64) -> Parameter {
    parameter("friction", "Friction", "", mu, 0., 1.5)
}
const fn ball(mm: f64) -> Parameter {
    parameter("diameter_mm", "Ball diameter", "mm", mm, 4., 60.)
}
const SEED: Parameter = parameter("seed", "Surface seed", "", 42., 0., 4294967295.);

pub const CONTROLS: &[(&str, &[Parameter])] = &[
    ("rod", &[radius(4.), mass(20.)]),
    (
        "gait",
        &[
            parameter("body_kg", "Body mass", "kg", 74., 20., 160.),
            parameter("leg_kn_m", "Leg stiffness", "kN/m", 18., 5., 55.),
            parameter("cadence", "Cadence", "steps/min", 110., 60., 230.),
            parameter("stance", "Contact time / step interval", "", 1.14, 0.5, 1.4),
            parameter("roll", "Forefoot landing / stance", "", 0.15, 0.025, 0.32),
            parameter("spacing_mm", "Heel to forefoot", "mm", 170., 70., 260.),
            parameter("bearing_deg", "Travel angle", "°", 180., -180., 180.),
            parameter("sole_mm", "Sole thickness", "mm", 18., 4., 45.),
            parameter("sole_mpa", "Effective sole modulus", "MPa", 1.4, 0.4, 15.),
            parameter("loss_ratio", "Sole damping ratio", "", 0.34, 0.12, 0.8),
            parameter("tread_mm", "Tread pitch", "mm", 6., 1., 20.),
            parameter("scuff_mm", "Tangential travel", "mm", 22., 0., 100.),
            friction(0.64),
            parameter("roughness_um", "Surface relief", "µm", 55., 0., 500.),
            grain(0.55),
            parameter(
                "support_mn_m",
                "Foundation stiffness",
                "MN/m",
                3.,
                0.5,
                300.,
            ),
            parameter(
                "support_kg",
                "Participating floor mass",
                "kg",
                11.,
                3.,
                250.,
            ),
            parameter(
                "support_loss",
                "Foundation damping ratio",
                "",
                0.14,
                0.04,
                0.9,
            ),
            parameter("cavity_mm", "Air gap (0 for solid)", "mm", 150., 0., 500.),
            parameter("gravel", "Loose stone coverage", "", 0., 0., 1.),
            parameter("stone_mm", "Typical stone diameter", "mm", 7., 2., 16.),
            SEED,
        ],
    ),
    ("peg", &[radius(9.), mass(32.)]),
    (
        "step",
        &[
            parameter("mass_g", "Effective impact mass", "g", 1400., 100., 5000.),
            radius(32.),
            parameter("spacing_mm", "Heel to forefoot", "mm", 165., 10., 360.),
            parameter("delay_ms", "Foot roll time", "ms", 90., 15., 350.),
            parameter("toe_ratio", "Forefoot speed ratio", "", 0.55, 0.05, 1.),
            parameter("bearing_deg", "Travel angle", "°", 0., -180., 180.),
        ],
    ),
    (
        "latch",
        &[
            parameter("mass_g", "Effective stop mass", "g", 1200., 100., 5000.),
            radius(20.),
            parameter("bolt_g", "Slider mass", "g", 40., 10., 150.),
            parameter("bolt_radius_mm", "Slider radius", "mm", 4., 1., 15.),
            parameter("spring_n_m", "Spring stiffness", "N/m", 120., 20., 600.),
            parameter("travel_mm", "Slider travel", "mm", 8., 1., 15.),
        ],
    ),
    ("mallet", &[radius(25.), mass(150.)]),
    ("knuckle", &[radius(12.), mass(60.)]),
    ("floor", &[radius(10.)]),
    ("drop", &[radius(10.)]),
    ("pair", &[radius(5.)]),
    ("rattle", &[ball(8.)]),
    ("roll", &[ball(20.), grain(2.5), rough(7.), SEED]),
    (
        "rub",
        &[load(0.6), grain(0.45), rough(1.), friction(0.28), SEED],
    ),
    (
        "scrape",
        &[load(1.5), grain(1.5), rough(25.), friction(0.45), SEED],
    ),
];

fn parameters(tool: &str) -> Option<&'static [Parameter]> {
    CONTROLS
        .iter()
        .find(|(name, _)| *name == tool)
        .map(|&(_, params)| params)
}

impl Recipe {
    pub(super) fn validate_contacts(&self) -> Result<(), String> {
        for (tool, values) in &self.contacts {
            let params = parameters(tool).ok_or("Unknown contact settings")?;
            for (key, &value) in values {
                let p = params
                    .iter()
                    .find(|p| p.key == key)
                    .ok_or("Unknown contact parameter")?;
                if !(p.min..=p.max).contains(&value) || (key == "seed" && value.fract() != 0.) {
                    return Err(format!(
                        "{} must be {}–{} {}{}",
                        p.label,
                        p.min,
                        p.max,
                        p.unit,
                        if key == "seed" { "(whole number)" } else { "" }
                    ));
                }
            }
        }
        Ok(())
    }

    pub(super) fn setting(&self, key: &str) -> f64 {
        self.contacts
            .get(&self.striker)
            .and_then(|map| map.get(key))
            .copied()
            .or_else(|| super::materials::setting(&self.material, &self.striker, key))
            .unwrap_or_else(|| default_value(&self.striker, key))
    }
    pub(super) fn impact_tool(&self) -> Result<Striker, String> {
        let floor = matches!(self.striker.as_str(), "drop" | "floor");
        let mut tool = striker(if floor { "floor" } else { &self.striker })?;
        tool.radius = self.setting("radius_mm") / 1000.;
        if !floor {
            tool.mass = self.setting("mass_g") / 1000.;
        }
        Ok(tool)
    }
}
pub(super) fn default_value(tool: &str, key: &str) -> f64 {
    parameters(tool)
        .and_then(|params| params.iter().find(|p| p.key == key))
        .expect("internal contact field")
        .default
}
