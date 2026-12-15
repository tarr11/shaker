//! Two independent contacts exciting the same vibrating surface.
//! Effective contact masses model the short impacts, not static body weight.
use super::*;
use crate::render::{Contact, Hit, RATE};

pub(super) fn doublet(at: Contact, r: &Recipe, seconds: f64, times: &mut Vec<f64>) -> Hit {
    let body = at.body;
    let latch = r.striker == "latch";
    let (node, delay, speed, mass, radius, material) = if latch {
        // At bumper contact a compressed, unloaded spring releases a steel
        // slider. At equilibrium the slider hits the end of its travel.
        // The ideal spring supplies the second impulse, independently of
        // the closing speed. No coupling to the frame or sliding friction.
        let mass = r.setting("bolt_g") * 0.001;
        let omega = (r.setting("spring_n_m") / mass).sqrt();
        (
            at.node,
            std::f64::consts::FRAC_PI_2 / omega,
            r.setting("travel_mm") * 0.001 * omega,
            mass,
            r.setting("bolt_radius_mm") * 0.001,
            "steel",
        )
    } else {
        (
            forefoot(&at, r).0,
            r.setting("delay_ms") * 0.001,
            r.speed * r.setting("toe_ratio"),
            r.setting("mass_g") * 0.001,
            r.setting("radius_mm") * 0.001,
            "rubber",
        )
    };
    let impact = |node, speed, mass, radius, material: &str| {
        render::strike(
            body,
            &Strike {
                node,
                speed,
                seconds,
                listener: at.listener,
                direction: None,
                substeps: 16,
                max_contact: 0.04,
                striker: Striker {
                    mass,
                    radius,
                    material: material::named(material).unwrap(),
                },
            },
            &AIR,
        )
    };
    let mut first = impact(
        at.node,
        r.speed,
        r.setting("mass_g") * 0.001,
        r.setting("radius_mm") * 0.001,
        "rubber",
    );
    let second = impact(node, speed, mass, radius, material);
    let offset = (delay * RATE).round() as usize;
    times.push(offset as f64 / RATE);
    first.audio.resize(offset + second.audio.len(), 0.);
    for (sum, x) in first.audio[offset..].iter_mut().zip(second.audio) {
        *sum += x
    }
    first
}

pub(super) fn forefoot(at: &Contact, r: &Recipe) -> (usize, [f64; 3]) {
    let body = at.body;
    let n = body.normals[at.node];
    // Use projected local X as the heading reference, local Y on end faces.
    let axis = if n[0].abs() < 0.9 { 0 } else { 1 };
    let mut tangent: [f64; 3] = std::array::from_fn(|i| {
        if i == axis {
            1. - n[i] * n[axis]
        } else {
            -n[i] * n[axis]
        }
    });
    let length = tangent.iter().map(|v| v * v).sum::<f64>().sqrt();
    tangent.iter_mut().for_each(|x| *x /= length);
    let lateral: [f64; 3] = std::array::from_fn(|i| {
        n[(i + 1) % 3] * tangent[(i + 2) % 3] - n[(i + 2) % 3] * tangent[(i + 1) % 3]
    });
    let (sin, cos) = r.setting("bearing_deg").to_radians().sin_cos();
    let heading: [f64; 3] = std::array::from_fn(|i| tangent[i] * cos + lateral[i] * sin);
    let position = std::array::from_fn(|i| {
        body.nodes[at.node * 3 + i] + r.setting("spacing_mm") * 0.001 * heading[i]
    });
    (body.nearest_surface_node(position), heading)
}
