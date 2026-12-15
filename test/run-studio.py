"""Run the Studio integration checks against an isolated loopback process."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[1]
os.chdir(root)
env = os.environ.copy()
env.setdefault("RAYON_NUM_THREADS", "4")
env.pop("LOCAL_UI", None)
studio = Path(env.get("CARGO_TARGET_DIR", "target")) / "release" / ("studio.exe" if os.name == "nt" else "studio")
if "--built" not in sys.argv:
    subprocess.run(["cargo", "build", "--release", "--bin", "studio"], check=True, env=env)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    host, port = sock.getsockname()
env.update(STUDIO_URL=f"http://{host}:{port}", STUDIO_BIN=str(studio))
server = subprocess.Popen([studio, "serve", str(port)], env=env)
try:
    for _ in range(100):
        if server.poll() is not None:
            raise RuntimeError("Studio exited before startup")
        try:
            with socket.create_connection((host, port), timeout=1):
                break
        except OSError:
            time.sleep(0.1)
    else:
        raise TimeoutError("Studio did not start within ten seconds")
    subprocess.run([sys.executable, "-B", "test/adapter.py"], env=env, check=True, timeout=60)
    subprocess.run([sys.executable, "-B", "test/client.py"], env=env, check=True, timeout=600)
    subprocess.run([sys.executable, "-B", "clients/python/footsteps.py"], env=env, check=True, timeout=120)
    subprocess.run([sys.executable, "-B", "clients/python/interactions.py"], env=env, check=True, timeout=120)
    subprocess.run([sys.executable, "-B", "clients/game/build.py"], env=env, check=True, timeout=300)
    for script in ["test/gait.py", "clients/python/gait.py"]:
        subprocess.run([sys.executable, "-B", script], env=env, check=True, timeout=180)
    for url in ["", env["STUDIO_URL"] + "/gait"]:
        subprocess.run(["node", "test/gait.mjs"], env={**env, "GAIT_URL": url}, check=True, timeout=90)
    subprocess.run(["node", "test/game.mjs"], env=env, check=True, timeout=90)
    for script in ["test/player", "test/api", "test/console", "test/variations", "test/responsive", "test/studio", "test/strike", "test/contact", "test/layers", "test/dimensions", "test/capture", "test/water", "test/rooms", "test/materials", "test/collection", "test/gltf",
                   "research/listening/bake", "test/prepare", "test/listening", "test/regenerate"]:
        subprocess.run(["node", script + ".mjs"], env=env, check=True, timeout=600)
    subprocess.run([sys.executable, "-B", "test/unreal.py", studio, env["STUDIO_URL"]],
                   env=env, check=True, timeout=600)
finally:
    server.terminate()
    try:
        server.wait(timeout=5)
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()
