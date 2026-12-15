//! A small deterministic vocabulary for creating and revising recipes.
//! Reject unknown words instead of pretending to have understood them.
use super::{MATERIALS, Recipe, library};
use crate::room::Room;

pub fn spaces() -> Vec<(&'static str, Room)> {
    [
        ("Outdoors", [100., 100., 100.], [1.; 6]),
        ("Studio", [5., 4., 3.], [0.67, 0.62, 0.53, 0.65, 0.48, 0.68]),
        (
            "Kitchen",
            [6., 4., 2.8],
            [0.14, 0.21, 0.11, 0.16, 0.08, 0.19],
        ),
        (
            "Glass hall",
            [38., 16., 12.],
            [0.07, 0.07, 0.06, 0.06, 0.1, 0.11],
        ),
    ]
    .into_iter()
    .map(|(name, size, absorption)| {
        (
            name,
            Room {
                size,
                absorption,
                source: [1., 1.6, 1.35],
                stereo: None,
                listener: [3., 1.6, 1.35],
            },
        )
    })
    .collect()
}

pub fn describe(current: &Recipe, words: &str) -> Result<Recipe, String> {
    if words.len() > 512 {
        return Err("Keep the description under 512 bytes".into());
    }
    let input = words
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase()
        .replace([',', ';'], " ")
        .replace("glass hall", "hall")
        .replace("sealed cardboard box", "sealed cardboard case")
        .replace("cardboard box", "cardboard carton")
        .replace("steel rod", "rod")
        .replace("rubber mallet", "mallet")
        .replace("aluminum", "aluminium")
        .replace("concrete floor", "floor");
    let mut tokens = input.split_whitespace().peekable();
    let presets = library();
    let mut object = None;
    let mut partner = None;
    let mut material = None;
    let mut contact = None;
    let mut space = None;
    let (mut wall, mut size, mut speed) = (None, None, None);
    let mut dims = [None; 3];
    let mut relative = None;
    let mut detail = None;
    let mut shell = None;
    let mut sealed = None;
    let mut expect_wall = false;
    let mut pair = false;
    while let Some(word) = tokens.next() {
        if let Some(r) = presets.iter().find(|p| p.name.eq_ignore_ascii_case(word)) {
            if pair {
                if partner.replace(r).is_some() {
                    return Err("Specify just one other prop".into());
                }
            } else if object.replace(r).is_some() {
                return Err("Use 'against' between two props".into());
            }
        } else if MATERIALS.contains(&word) {
            if material.replace(word).is_some() {
                return Err("Specify one material for the primary prop".into());
            }
        } else if word.as_bytes()[0].is_ascii_digit() || word.starts_with('.') {
            let end = word
                .find(|c: char| !c.is_ascii_digit() && c != '.')
                .unwrap_or(word.len());
            let value = word[..end]
                .parse::<f64>()
                .map_err(|_| format!("Check '{word}'"))?;
            let unit = if end == word.len() {
                tokens.next().unwrap_or("")
            } else {
                &word[end..]
            };
            if unit == "m/s" {
                speed = Some(value);
                continue;
            }
            let mm = value
                * match unit {
                    "mm" => 1.,
                    "cm" => 10.,
                    "m" => 1000.,
                    "in" | "inch" | "inches" => 25.4,
                    _ => return Err("Use mm, cm, m or in for size, or m/s for speed".into()),
                };
            let after = tokens
                .next_if(|s| matches!(*s, "wall" | "walls" | "thick"))
                .is_some();
            if expect_wall || after {
                wall = Some(mm);
                expect_wall = false
            } else if let Some(axis) =
                tokens.next_if(|s| matches!(*s, "wide" | "tall" | "high" | "deep"))
            {
                let i = match axis {
                    "wide" => 0,
                    "deep" => 2,
                    _ => 1,
                };
                if dims[i].replace(mm).is_some() {
                    return Err("Give each dimension only once.".into());
                }
            } else if size.replace(mm).is_some() {
                return Err("Label the thickness, for example '5 mm wall'".into());
            }
        } else {
            match word {
                "a" | "an" | "the" | "make" | "it" | "with" | "using" | "at" | "in" | "to"
                | "of" | "hit" | "tap" | "strike" | "by" | "and" | "long" | "wide" | "tall"
                | "as" | "large" | "size" | "from" | "change" | "on" => {}
                "wall" | "walls" => expect_wall = true,
                "solid" => {
                    wall = Some(0.);
                    shell = Some(false)
                }
                "grid" => shell = Some(false),
                "shell" => shell = Some(true),
                "sealed" => {
                    shell = Some(true);
                    sealed = Some(true)
                }
                "unsealed" => sealed = Some(false),
                "double" | "twice" => relative = Some(2.),
                "half" => relative = Some(0.5),
                "footstep" | "footfall" | "gait" => contact = Some("gait"),
                "latch" | "step" | "peg" | "rod" | "knuckle" | "mallet" | "drop" | "rub"
                | "scrape" | "roll" | "rattle" => contact = Some(word),
                "floor" if contact != Some("drop") => contact = Some(word),
                "floor" => {}
                "against" => pair = true,
                "dry" => space = Some(None),
                "kitchen" | "outdoors" | "studio" | "hall" => {
                    space = Some(
                        spaces()
                            .into_iter()
                            .find(|(name, _)| name.to_ascii_lowercase().contains(word))
                            .map(|(_, r)| r),
                    )
                }
                "preview" => detail = Some(false),
                "detailed" => detail = Some(true),
                _ => {
                    return Err(format!(
                        "Unknown word '{word}'. Try '30 cm steel bowl, 6 mm wall, mallet'."
                    ));
                }
            }
        }
    }
    if expect_wall || (pair && partner.is_none()) {
        return Err("Finish the wall thickness or second prop".into());
    }
    if object.is_none()
        && partner.is_none()
        && material.is_none()
        && contact.is_none()
        && space.is_none()
        && wall.is_none()
        && size.is_none()
        && dims.iter().all(Option::is_none)
        && speed.is_none()
        && relative.is_none()
        && shell.is_none()
        && sealed.is_none()
        && detail.is_none()
    {
        return Err("Name a prop or a change to make".into());
    }
    let mut r = object.unwrap_or(current).clone();
    if let Some(m) = material {
        r.material = m.into();
        r.properties = None
    }
    if let Some(scale) = relative {
        if size.is_some() {
            return Err("Choose a relative or absolute size".into());
        }
        r.size_mm *= scale;
        r.wall_mm *= scale;
        if let Some(skin) = &mut r.facing {
            skin.thickness_mm *= scale;
        }
    }
    if let Some(v) = size {
        r.size_mm = v
    }
    if let Some(v) = wall {
        r.wall_mm = v
    }
    if let Some(v) = speed {
        r.speed = v
    }
    if let Some(v) = space {
        r.room = v
    }
    if let Some(v) = sealed {
        r.sealed = v
    }
    if let Some(v) = shell {
        r.shell = v;
        if !v {
            r.facing = None;
            r.sealed = false;
            r.crease_n = 0.
        }
    }
    if let Some(v) = detail {
        r.detail = v
    }
    if let Some(p) = partner {
        r.partner = Some(Box::new(p.clone()));
        r.striker = "pair".into()
    } else if let Some(v) = contact {
        r.partner = None;
        r.striker = v.into();
    }
    if dims.iter().any(Option::is_some) {
        if size.is_some() || relative.is_some() {
            return Err("Use width, height and depth separately from overall scale.".into());
        }
        return r.reshape(Some(dims));
    }
    r.validate()?;
    Ok(r)
}
