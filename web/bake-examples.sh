#!/bin/bash
# Generate the standalone demos and the audio for the listening gallery.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target
log=$(mktemp)
target/release/studio serve 0 2>"$log" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; rm "$log"' EXIT
for i in {1..100}; do
  grep -q 'http://127.0.0.1:' "$log" && break
  sleep .1
done
STUDIO_URL=$(grep -oE 'http://127.0.0.1:[0-9]+' "$log" |head -1)
export STUDIO_URL
node research/listening/bake.mjs
for experiment in example footsteps interactions gait; do
  python3 -B "clients/python/$experiment.py"
done
python3 -B clients/game/build.py
