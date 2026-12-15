//! Materials: the handful of numbers the physics needs.

/// young (Pa), poisson, density (kg/m³), loss (fraction of vibration energy lost per radian),
/// contact_young (Pa, stiffness when something presses into the surface), restitution.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Material {
    pub young: f64,
    pub poisson: f64,
    pub density: f64,
    pub loss: f64,
    pub contact_young: f64,
    pub restitution: f64,
}

const fn m(
    young: f64,
    poisson: f64,
    density: f64,
    loss: f64,
    contact_young: f64,
    restitution: f64,
) -> Material {
    Material {
        young,
        poisson,
        density,
        loss,
        contact_young,
        restitution,
    }
}

/// Prototype defaults from src/props.js, plus an illustrative brass alloy.
pub fn named(name: &str) -> Option<Material> {
    #[cfg(feature = "studio")]
    if let Some(m) = crate::studio::materials::custom(name) {
        return Some(m);
    }
    builtin(name)
}

pub(crate) fn builtin(name: &str) -> Option<Material> {
    Some(match name {
        "brass" => m(100e9, 0.34, 8500., 0.001, 100e9, 0.55),
        "steel" => m(200e9, 0.29, 7850.0, 0.002, 200e9, 0.6),
        "aluminium" => m(70e9, 0.33, 2700.0, 0.002, 70e9, 0.55),
        "glass" => m(70e9, 0.22, 2500.0, 0.0025, 70e9, 0.6),
        "ceramic" => m(60e9, 0.2, 2300.0, 0.005, 60e9, 0.5),
        "concrete" => m(30e9, 0.2, 2400.0, 0.03, 30e9, 0.3),
        "pine" => m(8e9, 0.3, 500.0, 0.035, 0.6e9, 0.4),
        "oak" => m(11e9, 0.3, 700.0, 0.03, 1.2e9, 0.45),
        "plastic" => m(2.3e9, 0.35, 1050.0, 0.04, 2.3e9, 0.5),
        "cardboard" => m(1.0e9, 0.3, 125.0, 0.12, 3e6, 0.15),
        "rubber" => m(0.01e9, 0.48, 1100.0, 0.3, 0.01e9, 0.6),
        "knuckle" => m(1e9, 0.4, 1500.0, 0.3, 30e6, 0.2),
        "diamond" => m(1050e9, 0.1, 3520.0, 0.0005, 1050e9, 0.8),
        _ => return None,
    })
}
