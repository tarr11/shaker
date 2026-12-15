"""Check the downloadable MCP adapter against this checkout.

Run with --install to install dependencies in a temporary directory and
exercise the packaged adapter over HTTP. The default check stays offline
apart from the configured Studio server.
"""
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
url = os.environ.get("STUDIO_URL", "http://127.0.0.1:8371")
files = {
    "clients/mcp/" + name
    for name in ("package.json", "package-lock.json", "endpoint.mjs", "discover.mjs", "server.mjs", "setup.mjs", "test.mjs")
}
files.update(["skills/soundlab/SKILL.md", "skills/soundlab/agents/openai.yaml"])
prefix = "soundlab-mcp/"
with urlopen(url + "/soundlab-mcp.zip", timeout=15) as response:
    assert response.headers.get_content_type() == "application/zip"
    data = response.read()
with ZipFile(io.BytesIO(data)) as archive, TemporaryDirectory() as temp:
    assert sorted(archive.namelist()) == sorted(prefix + name for name in files | {"README.md", "package.json"})
    for name in files:
        assert archive.read(prefix + name) == (root / name).read_bytes()
    assert archive.read(prefix + "README.md") == (root / "clients/mcp/remote.md").read_bytes()
    assert json.loads(archive.read(prefix + "package.json"))["scripts"] == {
        "setup:mcp": "node clients/mcp/setup.mjs"
    }
    print("Adapter ZIP contents match the source release")
    if "--install" in sys.argv:
        archive.extractall(temp)
        cwd = Path(temp) / "soundlab-mcp"
        env = os.environ.copy()
        env.pop("INIT_CWD", None)
        args = [shutil.which("npm"), "run", "--silent", "setup:mcp", "--", "./sounds",
                "--url", url, "--project", ".", "--format", "json"]
        config = json.loads(subprocess.check_output(args, cwd=cwd, env=env, timeout=150))
        command = config["mcpServers"]["soundlab"]
        assert command["args"] == [str(cwd / "clients/mcp/server.mjs"), str(cwd / "sounds"), "--url", url, "--project", str(cwd)]
        assert not (cwd / "target").exists()
        subprocess.run([command["command"], "clients/mcp/test.mjs", "--url", url],
                       cwd=cwd, env=env, check=True, timeout=300)
