//! Browser instrument. The same library also runs natively for parity checks.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use soundlab_physics::{
    material::named,
    render::{self, AIR, Object, Strike, Striker},
    room::Room,
};

#[derive(Deserialize)]
struct Model {
    name: String,
    material: String,
    mass: f64,
    centre: [f64; 3],
    nodes: usize,
    facets: usize,
    hz: Vec<f64>,
    data: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Scene {
    version: u8,
    object: String,
    material: String,
    size: f64,
    striker: String,
    speed: f64,
    distance: f64,
    room: String,
    point: [f64; 2],
}

pub struct Instrument {
    name: String,
    base: Object,
    tuned: Option<(String, f64, Object)>,
    // Contact duration, peak force, lowest retained frequency, mode count, travel time.
    pub measurements: [f64; 5],
}

impl Instrument {
    // Read the shell solver's packed geometry and mass-normalised mode shapes.
    pub fn load(bytes: &[u8]) -> Option<Self> {
        let m: Model = serde_json::from_slice(bytes).ok()?;
        if !(4..=4096).contains(&m.nodes)
            || !(1..=4096).contains(&m.facets)
            || !(1..=256).contains(&m.hz.len())
        {
            return None;
        }
        let buf = STANDARD.decode(m.data).ok()?;
        let n = 3 * m.nodes;
        if buf.len() != 4 * n + 16 * m.facets + (4 + 2 * n) * m.hz.len() {
            return None;
        }
        let mut words = buf.chunks_exact(4).map(|s| s.try_into().unwrap());
        let nodes = words
            .by_ref()
            .take(n)
            .map(|s| f32::from_le_bytes(s) as f64)
            .collect();
        let faces: Vec<[u32; 4]> = (0..m.facets)
            .map(|_| std::array::from_fn(|_| u32::from_le_bytes(words.next().unwrap())))
            .collect();
        if faces.iter().flatten().any(|&v| v as usize >= m.nodes) {
            return None;
        }
        let shapes = &buf[4 * n + 16 * m.facets + 4 * m.hz.len()..];
        let modes =
            m.hz.into_iter()
                .zip(shapes.chunks_exact(2 * n))
                .map(|(hz, shape)| {
                    let factor = f32::from_le_bytes(words.next().unwrap()) as f64;
                    (
                        hz,
                        shape
                            .chunks_exact(2)
                            .map(|s| i16::from_le_bytes(s.try_into().unwrap()) as f64 * factor)
                            .collect(),
                    )
                })
                .collect();
        Some(Self {
            name: m.name,
            base: Object::new(
                nodes,
                faces,
                m.centre,
                m.mass,
                named(&m.material)?,
                modes,
                &AIR,
            ),
            tuned: None,
            measurements: [0.; 5],
        })
    }

    pub fn play(&mut self, bytes: &[u8]) -> Option<Vec<u8>> {
        let s: Scene = serde_json::from_slice(bytes).ok()?;
        if s.version != 1
            || s.object != self.name
            || !(0.6..=1.8).contains(&s.size)
            || !(0.25..=4.).contains(&s.distance)
            || !(0.2..=3.).contains(&s.speed)
            || !(-1.0..=1.).contains(&s.point[0])
            || !(0.0..=1.).contains(&s.point[1])
            || !matches!(
                s.material.as_str(),
                "ceramic" | "glass" | "diamond" | "brass"
            )
        {
            return None;
        }
        let (tool, radius, mass) = match s.striker.as_str() {
            "wood" => ("oak", 0.009, 0.035),
            "steel" => ("steel", 0.005, 0.02),
            "rubber" => ("rubber", 0.025, 0.15),
            _ => return None,
        };
        let (size, loss) = match s.room.as_str() {
            "dry" => ([10., 10., 4.], 1.),
            "studio" => ([6., 8., 3.], 0.46),
            "hall" => ([14., 21., 9.], 0.12),
            _ => return None,
        };
        let room = Room {
            size,
            absorption: [loss; 6],
            source: [2.1, 5.4, 1.2],
            listener: [2.1, 5.4 - s.distance, 1.2],
            stereo: None,
        };
        if !self
            .tuned
            .as_ref()
            .is_some_and(|(m, k, _)| m == &s.material && *k == s.size)
        {
            self.tuned = Some((
                s.material.clone(),
                s.size,
                self.base.retune(named(&s.material)?, s.size, 20000., &AIR),
            ));
        }
        let obj = &self.tuned.as_ref()?.2;
        // Point is a horizontal coordinate on the visible half and a height fraction.
        let top = obj.nodes.chunks_exact(3).map(|p| p[2]).fold(0., f64::max);
        let z = s.point[1] * top;
        let r = obj
            .nodes
            .chunks_exact(3)
            .min_by(|a, b| (a[2] - z).abs().total_cmp(&(b[2] - z).abs()))?;
        let rad = r[0].hypot(r[1]);
        let x = s.point[0];
        let node = obj.nearest_node([rad * x, -rad * (1. - x * x).sqrt(), z]);
        let hit = render::strike(
            obj,
            &Strike {
                node,
                striker: Striker {
                    material: named(tool)?,
                    radius,
                    mass,
                },
                direction: None,
                speed: s.speed,
                listener: [0., -1., top * 0.6],
                seconds: render::ring_seconds(obj, 0.4, 3.),
                substeps: 16,
                max_contact: 0.04,
            },
            &AIR,
        );
        let peak = |a: &[f64]| a.iter().copied().map(f64::abs).fold(0., f64::max);
        let audio = room.record(&hit.audio, false).ok()?;
        if !audio.iter().all(|v| v.is_finite()) || peak(&audio) < 1e-12 {
            return None;
        }
        // Compress the dry peak range for audition, retaining distance and room changes.
        let gain = (0.48 / peak(&hit.audio).powf(0.8)).min(0.89 / peak(&audio));
        self.measurements = [
            hit.contact_ms,
            hit.peak_force,
            obj.modes
                .iter()
                .map(|m| m.hz)
                .reduce(f64::min)
                .unwrap_or(0.),
            obj.modes.len() as f64,
            1000. * room.direct_distance() / AIR.speed,
        ];
        Some(render::wav(&audio, gain))
    }
}

// The single worker owns the module. JS copies bytes in, then copies the WAV out
// before the next call. No host pointers, filesystem, imports or shared memory.
#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::Instrument;
    use std::cell::RefCell;
    thread_local! {
        static BUFFER:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};
        static CURRENT:RefCell<Option<Instrument>>=const{RefCell::new(None)};
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn buffer(len: usize) -> *mut u8 {
        if len > 8 * 1024 * 1024 {
            return std::ptr::null_mut();
        }
        BUFFER.with_borrow_mut(|b| {
            if len > 0 {
                b.resize(len, 0)
            }
            b.as_mut_ptr()
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn load() -> bool {
        BUFFER.with_borrow(|b| {
            CURRENT.with_borrow_mut(|m| {
                *m = Instrument::load(b);
                m.is_some()
            })
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn measurement(index: usize) -> f64 {
        CURRENT.with_borrow(|m| {
            m.as_ref()
                .and_then(|m| m.measurements.get(index).copied())
                .unwrap_or(f64::NAN)
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn play() -> usize {
        BUFFER.with_borrow_mut(|b| {
            CURRENT.with_borrow_mut(|m| {
                if let Some(out) = m.as_mut().and_then(|i| i.play(b)) {
                    *b = out;
                    b.len()
                } else {
                    0
                }
            })
        })
    }
}
