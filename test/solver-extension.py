"""Exercise a third-party force solver against a prebuilt unmodified Studio."""

import base64
import io
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import wave

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "clients/python"))
from soundlab import Soundlab, SoundlabError

studio = root / "target/release/studio"
example = root / "extensions/ridges"
manifest = json.loads((example / "manifest.json").read_text())
oak = json.loads((example / "ridged-oak.json").read_text())

with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    env = dict(
        os.environ, SHAKER_MATERIALS=str(folder / "library"), RAYON_NUM_THREADS="3"
    )

    def cli(*args, ok=True):
        p = subprocess.run(
            [studio, *args], env=env, text=True, capture_output=True, timeout=10
        )
        assert (p.returncode == 0) == ok, (args, p.stderr)
        return p.stdout

    def write(name, data):
        file = folder / (name + ".json")
        file.write_text(json.dumps(data))
        return file

    def compile_module(name, source, *flags):
        src = folder / (name + ".c")
        src.write_text(source)
        wasm = src.with_suffix(".wasm")
        subprocess.run(
            [
                "clang",
                "--target=wasm32",
                "-O2",
                "-nostdlib",
                "-Wl,--no-entry,--strip-all,--export=shaker_input,--export=shaker_force",
                *flags,
                src,
                "-o",
                wasm,
            ],
            check=True,
        )
        return wasm

    def install(name, body, *flags, ok=True):
        code = (
            "void shaker_input(int slot, double value) {}\ndouble shaker_force(int i) {"
            + body
            + "}"
        )
        wasm = compile_module(name, code, *flags)
        package = dict(
            manifest, id=name, wasm_base64=base64.b64encode(wasm.read_bytes()).decode()
        )
        cli("solvers", "install", write(name, package), ok=ok)
        if ok:
            material = dict(oak, id=name + "-oak", solvers={"scrape": name})
            cli("materials", "install", write(material["id"], material))

    wasm = compile_module("ridges", (example / "ridges.c").read_text())
    packed = folder / "ridges.json"
    subprocess.run(
        [
            sys.executable,
            root / "extensions/pack.py",
            example / "manifest.json",
            wasm,
            packed,
        ],
        check=True,
    )
    cli("materials", "install", example / "ridge-spacing.json")
    cli("materials", "check", example / "ridged-oak.json", ok=False)
    cli("materials", "install", packed, ok=False)
    cli("solvers", "check", packed)
    cli("solvers", "install", packed)
    cli("solvers", "install", packed, ok=False)
    cli("materials", "install", example / "ridged-oak.json")
    cli(
        "materials",
        "install",
        write("wide", dict(oak, id="wide", properties={"ridge-spacing": 4})),
    )
    cli("materials", "check", write("invalid", dict(oak, properties={})), ok=False)
    cli(
        "materials",
        "check",
        write("invalid", dict(oak, solvers={"rod": "ridges-v1"})),
        ok=False,
    )
    package = json.loads(packed.read_text())
    cli(
        "solvers",
        "install",
        write(
            "units",
            dict(
                package, id="units", inputs=[dict(property="ridge-spacing", unit="m")]
            ),
        ),
    )
    cli(
        "materials",
        "check",
        write("invalid", dict(oak, solvers={"rub": "units"})),
        ok=False,
    )
    cli(
        "solvers", "check", write("invalid", dict(package, wasm_base64="bad")), ok=False
    )
    wrong = compile_module(
        "wrong", "void shaker_input(int i) {} double shaker_force(int i) {return 1.;}"
    )
    cli(
        "solvers",
        "check",
        write(
            "wrong",
            dict(
                package,
                id="wrong",
                wasm_base64=base64.b64encode(wrong.read_bytes()).decode(),
            ),
        ),
        ok=False,
    )
    install(
        "imports",
        "extern double host(int);return host(i);",
        "-Wl,--allow-undefined",
        ok=False,
    )
    install("nan", 'return __builtin_nan("");')
    install("excess", "return 1001.;")
    install("loop", 'for(;;) { __asm__ volatile(""); }')
    install("memory", "return 0.;", "-Wl,--initial-memory=4194304")
    install("trap", "__builtin_trap();")
    # Minimal module with a trapping start function. Inspection must not instantiate it.
    module = bytes.fromhex(
        "0061736d01000000"
        "010e0360027f7c0060017f017c600000"
        "030403000102"
        "071f020c7368616b65725f696e70757400000c7368616b65725f666f7263650001"
        "080102"
        "0a140302000b0b004400000000000000000b0300000b"
    )
    cli(
        "solvers",
        "install",
        write(
            "start",
            dict(package, id="start", wasm_base64=base64.b64encode(module).decode()),
        ),
    )
    cli(
        "materials",
        "install",
        write("start-oak", dict(oak, id="start-oak", solvers={"scrape": "start"})),
    )
    catalog = json.loads(cli("solvers", "list"))
    assert "wasm_base64" not in str(catalog)
    server = subprocess.Popen(
        [studio, "agent-worker"],
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        client = Soundlab(server.stdout.readline().strip(), timeout=10, retries=0)
        assert client.catalog()["solvers"] == catalog

        def recipe(material, action="scrape", speed=0.4):
            return dict(
                preset="board", set=dict(striker=action, material=material, speed=speed)
            )

        for name in ["start", "loop", "memory", "nan", "excess", "trap"]:
            spec = recipe(name + "-oak")
            assert client.inspect(**spec)["mass_kg"] > 0
            try:
                client.render(**spec)
            except SoundlabError as e:
                assert "Solver " + name + " failed" in str(e), e
                print(name, e)
            else:
                raise AssertionError("Faulty solver ran successfully: " + name)
        wav, info = client.render(**recipe("ridged-oak"))
        assert info["solver"] == "ridges-v1" and info["peak_pa"] > 0
        with wave.open(io.BytesIO(wav)) as w:
            assert w.getframerate() == 48000 and w.getnframes() == 96000
        assert client.render(**recipe("ridged-oak"))[0] == wav
        assert client.render(**recipe("wide"))[0] != wav
        assert client.render(**recipe("wide", speed=0.8))[0] == wav
        assert client.render(**recipe("ridged-oak", "rub"))[1]["solver"] == "ridges-v1"
        assert "solver" not in client.render(**recipe("ridged-oak", "rod"))[1]
        assert "solver" not in client.render(**recipe("oak"))[1]
        print(
            "Independent solver compilation, validation, isolation, force response and fallback passed"
        )
    finally:
        server.stdin.close()
        server.wait(timeout=10)
