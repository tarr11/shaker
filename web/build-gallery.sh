#!/bin/bash
# Optional research gallery. The standalone WASM build needs no data or Python packages.
set -euo pipefail
cd "$(dirname "$0")/.."
test -f test-artifacts/gravel/quick.html || { echo 'Build the gravel study first. See web/README.md.' >&2; exit 1; }
test -f data/footsteps/model.npz || { echo 'Fit the label model first. See web/README.md.' >&2; exit 1; }
command -v ffmpeg >/dev/null
npm run build:web
cargo build --locked --release --bin studio
bash web/bake-examples.sh
node web/instruments.mjs
for floor in wood snow leaves gravel; do
  python3 -B research/labels/footsteps.py --prompt "walking on $floor" --out "target/playground/experiments/audio/learned-$floor.wav"
done
node web/experiments.mjs
