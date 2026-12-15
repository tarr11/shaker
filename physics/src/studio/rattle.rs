//! One loose ball in a straight guide. For each impact, the outgoing
//! relative speed controls free flight to the opposite end of the guide.
use crate::{
    material,
    render::{self, AIR, Contact, Hit, RATE, Strike, Striker},
};

pub(super) fn rattle(
    at: Contact,
    speed: f64,
    wall: f64,
    radius: f64,
    seconds: f64,
    times: &mut Vec<f64>,
) -> Result<Hit, String> {
    let body = at.body;
    let pos = |i: usize| {
        [
            body.nodes[3 * i],
            body.nodes[3 * i + 1],
            body.nodes[3 * i + 2],
        ]
    };
    let a = pos(at.node);
    let opposite = body.nearest_surface_node(std::array::from_fn(|i| 2. * body.centre[i] - a[i]));
    let b = pos(opposite);
    let length = (0..3).map(|i| (b[i] - a[i]).powi(2)).sum::<f64>().sqrt();
    let gap = length - 2. * radius - 2. * wall;
    if gap < 0.001 {
        return Err(
            "The bead needs more room between the selected walls. Try a smaller diameter.".into(),
        );
    }
    let axis: [f64; 3] = std::array::from_fn(|i| (a[i] - b[i]) / length);
    let steel = material::named("steel").unwrap();
    let bead = Striker {
        radius,
        mass: 4. * std::f64::consts::PI * radius.powi(3) * steel.density / 3.,
        material: steel,
    };
    let mut strike = Strike {
        node: at.node,
        striker: bead,
        speed,
        listener: at.listener,
        seconds,
        direction: Some(axis),
        substeps: 16,
        max_contact: 0.04,
    };
    let first = render::strike_with_rebound(body, &strike, &AIR);
    let mut hit = first.first;
    let mut rebound = first.rebound;
    let mut contact = hit.contact_ms * 0.001;
    while rebound >= 0.05 && rebound < strike.speed && times.len() < 16 {
        let t = times.last().unwrap() + contact + gap / rebound;
        if t > 3. {
            break;
        }
        times.push(t);
        let even = times.len().is_multiple_of(2);
        strike.node = if even { opposite } else { at.node };
        strike.direction = Some(if even { axis.map(|x| -x) } else { axis });
        strike.speed = rebound;
        let next = render::strike_with_rebound(body, &strike, &AIR);
        let offset = (t * RATE).round() as usize;
        hit.audio.resize(offset + next.first.audio.len(), 0.);
        for (v, x) in hit.audio[offset..].iter_mut().zip(next.first.audio) {
            *v += x
        }
        rebound = next.rebound;
        contact = next.first.contact_ms * 0.001;
    }
    Ok(hit)
}
