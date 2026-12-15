"""Dependency-free Soundlab v1 client. All inputs and outputs stay in memory."""
import io
import json
from pathlib import Path
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import ZipFile


class SoundlabError(Exception):
    def __init__(self, status, error):
        super().__init__(error["message"])
        self.status = status
        self.code = error["code"]
        self.retryable = error["retryable"]


class Soundlab:
    def __init__(self, url="http://127.0.0.1:8371", timeout=300, retries=2):
        self.url = url.rstrip("/") + "/v1/"
        self.timeout = timeout
        self.retries = max(0, retries)

    def _send(self, operation, body=None):
        binary = isinstance(body, bytes)
        data = body if binary or body is None else json.dumps(body, allow_nan=False).encode()
        mime = "application/octet-stream" if binary else "application/json"
        request = Request(self.url + operation, data, {"Content-Type": mime})
        for attempt in range(self.retries + 1):
            try:
                with urlopen(request, timeout=self.timeout) as response:
                    if response.headers.get_content_type() == "application/json":
                        return json.load(response), {}
                    return response.read(), json.loads(response.headers.get("X-Soundlab", "{}"))
            except HTTPError as e:
                with e:
                    if e.headers.get_content_type() != "application/json":
                        raise
                    error = SoundlabError(e.code, json.load(e)["error"])
                    if not error.retryable or attempt == self.retries:
                        raise error from e
                    delay = int(e.headers.get("Retry-After", "2"))
                time.sleep(max(0, min(30, delay)))

    def catalog(self):
        return self._send("catalog")[0]

    def examples(self):
        return self._send("examples")[0]["examples"]

    def recipe(self, **design):
        return self._send("recipe", design)[0]

    def inspect(self, **design):
        return self._send("inspect", design)[0]

    def render(self, **design):
        """Return a pair of WAV bytes and diagnostic fields."""
        return self._send("render", design)

    def export(self, format, **design):
        if format not in ("bank", "unreal", "ir", "usd"):
            raise ValueError("Choose bank, unreal, ir or usd")
        return self._send(format, design)[0]

    def variations(self, takes, base=None):
        """Return an in-memory ZIP. Use as a context manager."""
        batch = {"takes": takes}
        if base is not None:
            batch["base"] = base
        return ZipFile(io.BytesIO(self._send("variations", batch)[0]))

    def import_scene(self, file):
        path = Path(file)
        ext = path.suffix.lower()
        if ext == ".obj":
            data = {"name": path.stem, "obj": path.read_text(encoding="utf8")}
            return self._send("import/obj", data)[0]["entries"]
        if ext not in (".usd", ".usda", ".usdc", ".glb", ".gltf"):
            raise ValueError("Choose USD, GLB, embedded glTF or OBJ")
        op = "import/usd" if ext.startswith(".usd") else "import/gltf"
        return self._send(op, path.read_bytes())[0]["entries"]

    def measure(self, wav):
        return self._send("measure", wav)[0]["peaks"]

    def compare(self, design, peaks, anchor=None):
        body = {"design": design, "peaks": peaks, "anchor": anchor}
        return self._send("compare-peaks", body)[0]

    def game(self, events, format="wav"):
        """Bake a complete event map. The ZIP includes a reusable soundlab.json."""
        data = {"format": format, "events": events}
        return ZipFile(io.BytesIO(self._send("game", data)[0]))

    def scene(self, entries, format="wav"):
        """Return a scene ZIP. Read scene.json for errors before using its banks."""
        data = {"format": format, "entries": entries}
        return ZipFile(io.BytesIO(self._send("scene", data)[0]))

    def resize(self, design, **goal):
        return self._send("resize", {"design": design, **goal})[0]

    def fit(self, design, mode, **measurements):
        body = {"design": design, "mode": mode, **measurements}
        return self._send("fit", body)[0]
