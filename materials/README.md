# Share a Shaker material

A material is a small JSON file. Install it once and use its ID in Blender,
Studio, Python, HTTP or MCP. Only the local tools read installed files.
The public WebAssembly playground has its own fixed set.

## Try one

From a source checkout, build the tools once with
`cargo build --locked --release --bin studio --example foley`.
Adding materials after that needs no rebuild.

```sh
target/release/studio materials check materials/japanese-hinoki.json
target/release/studio materials install materials/japanese-hinoki.json
target/release/studio materials list
target/release/studio materials show japanese-hinoki
```

The [hinoki example](japanese-hinoki.json) is an illustrative softwood.
Its values are guesses for a listening test. Shaker models a homogeneous,
isotropic solid, so the example does not capture grain direction.

**Restart an open Studio or MCP worker** after changing the library. Each
process reads one snapshot at startup. A fresh Blender Foley render loads
the library automatically.

- In Blender, name the active material `japanese-hinoki` or set the object's
  `shaker_material` string to that ID. Both targets and strikers can use it.
  Run the [Blender workflow](../clients/blender/README.md).
- In Studio, select the ID from the material list. It also works on shell facings.
- Ask an agent to check `soundlab_catalog` and call `soundlab_design` with
  `{"preset":"bar","set":{"material":"japanese-hinoki","striker":"rod"}}`.
  The same body works with `POST /v1/render`. The rendering machine needs
  the file when using a remote server.
- In Python use `lab.render(preset="bar", set={"material": "japanese-hinoki"})`.

## Author one

Use `target/release/studio materials show oak > my-wood.json` to start
from oak. **Change the ID** and adjust the values. Keep the format tag
`"type": "shaker-material-1"`. All six numbers are required.

| Field | Purpose | Accepted range |
| --- | --- | --- |
| `density_kg_m3` | Mass per unit volume | 10–30,000 kg/m³ |
| `young_gpa` | Bulk material stiffness for vibration | 0.0001–2,000 GPa |
| `poisson` | Lateral contraction under tension | −0.99–0.499 |
| `loss` | Fractional energy loss per radian of vibration | 0.00001–0.5 |
| `contact_young_gpa` | Local stiffness at contact | 0.0001–2,000 GPa |
| `restitution` | Rebound coefficient | 0–1 |

Use a distinct `id` of at most 64 lowercase ASCII letters, digits and hyphens,
starting with a letter. Built-ins are reserved. Optional `label`, `author`,
`license` and `source` fields each accept up to 512 bytes of single-line text.
Include provenance, measurement conditions and a license when sharing.
Source links are plain text. The loader never executes scripts or fetches URLs.
Unknown fields, symlinks and files over 16 KiB are rejected.

Already have a material in Studio? Choose **My materials → ↓ JSON** and
pass that file to `materials check` or `materials install`. Shaker converts
the label to an ID (for example, Cabinet oak becomes `cabinet-oak`) and
inherits Poisson ratio, contact stiffness and restitution from the base.
For an unlabeled Studio export the file stem supplies the ID. If the label
conflicts with a built-in, change it first. Use `materials show ID` to export
the full definition for sharing.

## Project libraries

`materials list` prints the folder first. By default it is
`$XDG_DATA_HOME/shaker/materials` or `~/.local/share/shaker/materials`.
Set `SHAKER_MATERIALS` to an absolute folder to replace the user library
for a project. For example, from this checkout run
`export SHAKER_MATERIALS="$PWD/materials"` to use the example directly.
Set the same variable in the MCP host environment if needed. Built-ins
remain available. Only put material JSON files in this directory.

Installation creates `<id>.json` and refuses to replace existing files.
To update, validate a replacement before swapping the file. To uninstall,
move it outside the folder. Invalid files stop startup with the path and
reason. Recipes and Blender shots reference IDs, so commit the JSON alongside
your project to keep old renders reproducible. Per-recipe overrides still
take priority over installed bulk properties.
