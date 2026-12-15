"""Combine a solver manifest and a compiled WebAssembly module without running it."""

import argparse
from base64 import b64encode
import json
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("manifest", type=Path)
parser.add_argument("module", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
data = json.loads(args.manifest.read_text(encoding="utf8"))
data["wasm_base64"] = b64encode(args.module.read_bytes()).decode("ascii")
encoded = (json.dumps(data, indent=2) + "\n").encode()
if len(encoded) > 16384:
    parser.error("The packed solver must fit in 16 KiB")
args.output.write_bytes(encoded)
