use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use soundlab_physics::studio::gltf::scene;

fn triangle() -> (Value, Vec<u8>) {
    let mut data: Vec<u8> = [0f32, 0., 0., 0.125, 0., 0., 0., 0.25, 0.]
        .into_iter()
        .flat_map(f32::to_le_bytes)
        .collect();
    data.extend_from_slice(&[0, 1, 2, 0]);
    let doc = json!({"asset":{"version":"2.0"},"scenes":[{"nodes":[0]}],"scene":0,
 "nodes":[{"scale":[3.,1.,1.],"children":[1,2]},{"name":"Cup","mesh":0},{"name":"Copy","mesh":0,"translation":[3.,2.,1.]}],
 "meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1,"material":0}]}],
 "materials":[{"name":"PolishedBrass"}],
 "buffers":[{"byteLength":40}],
 "bufferViews":[{"buffer":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":3}],
 "accessors":[{"bufferView":0,"componentType":5126,"type":"VEC3","count":3,"min":[0,0,0],"max":[0.125,0.25,0]},
 {"bufferView":1,"componentType":5121,"type":"SCALAR","count":3}]});
    (doc, data)
}
fn binary(doc: &Value, data: &[u8]) -> Vec<u8> {
    let mut text = serde_json::to_vec(doc).unwrap();
    while !text.len().is_multiple_of(4) {
        text.push(b' ')
    }
    let mut file = b"glTF".to_vec();
    file.extend(2u32.to_le_bytes());
    file.extend(((28 + text.len() + data.len()) as u32).to_le_bytes());
    file.extend((text.len() as u32).to_le_bytes());
    file.extend(b"JSON");
    file.extend(text);
    file.extend((data.len() as u32).to_le_bytes());
    file.extend(b"BIN\0");
    file.extend(data);
    file
}
#[test]
fn reads_glb_and_inline_scene() {
    let (mut doc, data) = triangle();
    let glb = binary(&doc, &data);
    doc["buffers"][0]["uri"] = json!(format!(
        "data:application/octet-stream;base64,{}",
        STANDARD.encode(&data)
    ));
    for file in [glb, serde_json::to_vec(&doc).unwrap()] {
        let nodes = scene(&file).unwrap();
        assert_eq!(nodes.len(), 2);
        let r = nodes[0].outcome.as_ref().unwrap();
        assert_eq!(r.size_mm, 375.);
        assert_eq!(r.material, "brass");
        assert_eq!(r.wall_mm, 5.);
        assert_eq!(nodes[1].outcome.as_ref().unwrap().obj, r.obj);
        assert_eq!(nodes[0].path, "/Node[0]/Cup[1]");
    }
}
#[test]
fn rejects_external_geometry_and_isolates_bad_nodes() {
    let (mut doc, mut data) = triangle();
    doc["nodes"][1]["name"] = json!("A");
    doc["nodes"][1]["scale"] = json!([0.001, 0.001, 0.001]);
    let rows = scene(&binary(&doc, &data)).unwrap();
    assert!(rows[0].outcome.is_err() && rows[1].outcome.is_ok());
    data[38] = 9;
    assert!(
        scene(&binary(&doc, &data))
            .unwrap()
            .iter()
            .all(|r| r.outcome.is_err())
    );
    doc["buffers"][0]["uri"] = json!("external.bin");
    assert!(scene(&serde_json::to_vec(&doc).unwrap()).is_err());
}
