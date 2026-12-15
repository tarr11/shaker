// Native media controls may probe the first two bytes before requesting audio.
use std::io::Cursor;
use tiny_http::{Header, Request, Response};

fn range(value: &str, len: usize) -> Option<std::ops::Range<usize>> {
    let (a, b) = value.strip_prefix("bytes=")?.split_once('-')?;
    let (start, end) = if a.is_empty() {
        (len.saturating_sub(b.parse().ok()?), len)
    } else {
        (
            a.parse().ok()?,
            if b.is_empty() {
                len
            } else {
                b.parse::<usize>().ok()?.saturating_add(1).min(len)
            },
        )
    };
    (start < end).then_some(start..end)
}
pub(super) fn response(req: &Request, data: Vec<u8>, kind: &str) -> Response<Cursor<Vec<u8>>> {
    let len = data.len();
    let header = |name: &str, v: &str| Header::from_bytes(name, v).unwrap();
    let requested = req.headers().iter().find(|h| h.field.equiv("Range"));
    let result = match requested {
        None => Response::from_data(data),
        Some(h) => match range(h.value.as_str(), len) {
            Some(r) => {
                let content = format!("bytes {}-{}/{}", r.start, r.end - 1, len);
                Response::from_data(data[r].to_vec())
                    .with_status_code(206)
                    .with_header(header("Content-Range", &content))
            }
            None => Response::from_data(Vec::new())
                .with_status_code(416)
                .with_header(header("Content-Range", &format!("bytes */{len}"))),
        },
    };
    result
        .with_header(header("Accept-Ranges", "bytes"))
        .with_header(header("Content-Type", kind))
        .with_chunked_threshold(len + 1)
}
