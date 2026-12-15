use soundlab_physics::studio::{library, usd};

#[test]
fn studio_roundtrip() {
    for r in library() {
        let usda = usd::write(&r).unwrap();
        let restored = usd::read(usda.into_bytes()).unwrap().remove(0);
        assert_eq!(restored.name, r.name);
        assert_eq!(restored.material, r.material);
        assert_eq!(restored.point, r.point);
        assert_eq!(restored.wall_mm, r.wall_mm);
        assert_eq!(restored.crease_n, r.crease_n);
        assert!((restored.size_mm - r.size_mm).abs() < 0.001);
        let mesh = restored.mesh().unwrap();
        let original = r.mesh().unwrap();
        assert_eq!(mesh.len(), original.len());
        assert!(mesh.iter().zip(original).all(|(a, b)| (a - b).abs() < 1e-6));
    }
}

#[test]
fn transforms_units_and_labels() {
    let src = r#"#usda 1.0
(
    metersPerUnit = 0.01
    upAxis = "Z"
)
def Xform "Group" {
    double3 xformOp:scale = (2, 1, 3)
    uniform token[] xformOpOrder = ["xformOp:scale"]
    def Mesh "SteelBoard" {
        point3f[] points = [(0,0,0), (1,0,0), (0,0,10)]
        int[] faceVertexCounts = [3]
        int[] faceVertexIndices = [0,1,2]
        custom double soundlab:wallMm = 5
    }
}
"#;
    let r = usd::read(src.as_bytes().to_vec()).unwrap().remove(0);
    assert_eq!(r.material, "steel");
    assert!((r.size_mm - 300.).abs() < 1e-6);
    assert_eq!(r.mesh().unwrap()[7], 0.5);
    assert!(usd::read(src.replace("0,1,2", "0,1,9").into_bytes()).is_err());
}

#[test]
fn binary_mesh() {
    use openusd::{sdf, usdc};
    let r = library().pop().unwrap();
    let layer = sdf::Layer::from_bytes("prop.usda", usd::write(&r).unwrap().into_bytes()).unwrap();
    let mut bytes = std::io::Cursor::new(vec![]);
    usdc::CrateWriter::write(layer.data(), &mut bytes).unwrap();
    let restored = usd::read(bytes.into_inner()).unwrap().pop().unwrap();
    assert_eq!(restored.name, r.name);
    assert!((restored.size_mm - r.size_mm).abs() < 1e-4);
}

#[test]
fn part_failures_are_isolated() {
    let one = usd::write(&library()[0]).unwrap();
    let scene = format!("{one}\ndef Mesh \"Empty\" {{}}\n");
    let rows = usd::scene(scene.into_bytes()).unwrap();
    assert_eq!(rows.len(), 2);
    assert!(rows.iter().any(|e| e.path == "/Bowl" && e.outcome.is_ok()));
    assert!(
        rows.iter()
            .any(|e| e.path == "/Empty" && e.outcome.is_err())
    );
}

#[test]
fn translated_copies_share_geometry() {
    let one = usd::write(&library().pop().unwrap()).unwrap();
    let mesh = &one[one.find("def Mesh").unwrap()..];
    let src = format!(
        r#"#usda 1.0
(
    metersPerUnit = 0.001
)
def Xform "A" {{
    {mesh}
}}
def Xform "B" {{
    double3 xformOp:translate = (5000000, 0, 0)
    uniform token[] xformOpOrder = ["xformOp:translate"]
    {mesh}
}}
"#
    );
    let rows = usd::read(src.into_bytes()).unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0], rows[1]);
}

#[test]
fn bound_material_and_mesh_overrides() {
    let src = r#"#usda 1.0
(
 metersPerUnit = 1
)
def Material "BrushedAluminum" {
 custom double soundlab:youngGPa = 68
 custom double soundlab:densityKgM3 = 2700
 custom double soundlab:loss = 0.002
}
def Material "Oak" {}
def Xform "Group" {
 rel material:binding = </BrushedAluminum>
 def Mesh "SteelPipe" {
  point3f[] points = [(0,0,0), (0.1,0,0), (0,0,0.1)]
  int[] faceVertexCounts = [3]
  int[] faceVertexIndices = [0,1,2]
 }
}
"#;
    let read = |s: &str| usd::read(s.as_bytes().to_vec()).unwrap().remove(0);
    let r = read(src);
    assert_eq!(r.material, "aluminium");
    assert_eq!(r.properties.unwrap().young_gpa, 68.);
    let child = src.replace("  point3f", "  rel material:binding = </Oak>\n  point3f");
    let r = read(&child);
    assert_eq!(r.material, "oak");
    assert!(r.properties.is_none());
    let r = read(&src.replace(
        "  point3f",
        "  custom string soundlab:material = \"brass\"\n  point3f",
    ));
    assert_eq!(r.material, "brass");
    assert!(r.properties.is_none());
    assert!(usd::read(src.replace("</BrushedAluminum>", "</Gone>").into_bytes()).is_err());
}

#[test]
fn common_asset_labels() {
    let carton = usd::labelled("CardboardBox", String::new());
    assert_eq!(carton.material, "cardboard");
    assert!(carton.wall_mm > 0.);
    let mug = usd::labelled("CoffeeMug", String::new());
    assert_eq!(mug.wall_mm, 5.);
}
