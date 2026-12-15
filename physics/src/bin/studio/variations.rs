//! Named takes. Keep labels out of paths and scripts, and share the exact
//! same listening package between HTTP clients and local MCP sessions.
use super::{api::*, *};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use std::io::{Cursor, Write};
use zip::{ZipWriter, write::SimpleFileOptions};

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Batch {
    base: Option<RequestSpec>,
    takes: Vec<Value>,
}

fn add(zip: &mut ZipWriter<Cursor<Vec<u8>>>, path: &str, bytes: &[u8]) -> Result<(), String> {
    zip.start_file(
        path,
        SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored),
    )
    .map_err(|e| e.to_string())?;
    zip.write_all(bytes).map_err(|e| e.to_string())
}

pub fn make(bytes: &[u8], studio: &mut Studio) -> Result<Reply, String> {
    let batch: Batch = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if !(2..=6).contains(&batch.takes.len()) {
        return Err("Supply 2–6 named takes".into());
    }
    let base = batch.base.map(resolve).transpose()?;
    let mut validated = Vec::new();
    let mut labels = std::collections::HashSet::new();
    let mut total = 0;
    for (i, mut take) in batch.takes.into_iter().enumerate() {
        let id = char::from(b'A' + i as u8);
        let fields = take
            .as_object_mut()
            .ok_or_else(|| format!("Take {id} must be an object"))?;
        let label = fields
            .remove("label")
            .and_then(|v| v.as_str().map(|s| s.trim().to_owned()))
            .unwrap_or_default();
        if label.is_empty()
            || label.len() > 96
            || label.chars().any(char::is_control)
            || !labels.insert(label.to_lowercase())
        {
            return Err(format!("Take {id} needs a unique label of 1–96 bytes"));
        }
        if let Some(source) = &base {
            if fields.contains_key("example")
                || fields.contains_key("recipe")
                || fields.contains_key("preset")
                || fields.contains_key("description")
            {
                return Err(format!(
                    "Take {id} inherits the base. Change set, room or dimensions_mm only"
                ));
            }
            fields.insert("recipe".into(), source.clone());
        }
        let value = serde_json::from_value(take)
            .map_err(|e| e.to_string())
            .and_then(resolve)
            .map_err(|e| format!("Take {id} ({label}): {e}"))?;
        let data = serde_json::to_vec(&value).unwrap();
        total += data.len();
        if data.len() > 16 * 1024 * 1024 || total > 48 * 1024 * 1024 {
            return Err("Reduce mesh size or number of takes".into());
        }
        validated.push((id, label, value, data));
    }
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let mut results = Vec::new();
    let mut embedded = String::new();
    for (id, label, r, data) in validated {
        let (wav, mut info) =
            render_value(studio, r).map_err(|e| format!("Take {id} ({label}): {e}"))?;
        let object = info.as_object_mut().unwrap();
        for key in ["cached", "solve_seconds", "impact_times"] {
            object.remove(key);
        }
        let audio = format!("{id}.wav");
        let recipe = format!("{id}.json");
        add(&mut zip, &audio, &wav)?;
        add(&mut zip, &recipe, &data)?;
        // Inline both files so the page can travel alone. IDs are generated
        // from A..F and standard base64 contains no HTML delimiters.
        for (name, content) in [(&audio, &wav), (&recipe, &data)] {
            embedded.push_str(&format!(
                r#"<script type="application/octet-stream" id="{name}">"#
            ));
            STANDARD.encode_string(content, &mut embedded);
            embedded.push_str("</script>");
        }
        results.push(json!({"id":id.to_string(),"label":label,"recipe":recipe,"wav":audio,"diagnostics":info}));
    }
    let manifest = json!({"format":"soundlab-takes-1","takes":results});
    add(
        &mut zip,
        "manifest.json",
        &serde_json::to_vec_pretty(&manifest).unwrap(),
    )?;
    // JSON data in a script element still needs HTML end-tag protection.
    let page = include_str!("../../../studio/takes.html")
        .replace("<!--ASSETS-->", &embedded)
        .replace(
            "__MANIFEST__",
            &manifest.to_string().replace('<', "\\u003c"),
        );
    add(&mut zip, "index.html", page.as_bytes())?;
    let out = zip.finish().map_err(|e| e.to_string())?.into_inner();
    Ok(("application/zip", out, None))
}
