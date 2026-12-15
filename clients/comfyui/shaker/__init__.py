"""Shaker nodes for ComfyUI. Only Render contacts the configured Studio."""

# SPDX-License-Identifier: Apache-2.0
import io
import json
import os
import wave
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import numpy as np
import torch


def _post(operation, data):
    base = os.environ.get("SHAKER_URL", "http://127.0.0.1:8371").rstrip("/")
    request = Request(
        f"{base}/v1/{operation}",
        json.dumps(data, allow_nan=False).encode(),
        {"Content-Type": "application/json"},
    )
    try:
        with urlopen(request, timeout=300) as response:
            return response.read(), json.loads(response.headers.get("X-Soundlab", "{}"))
    except HTTPError as exc:
        with exc:
            try:
                message = json.load(exc)["error"]["message"]
            except (ValueError, KeyError, TypeError):
                message = exc.reason
        raise RuntimeError(f"Shaker {operation} ({exc.code}): {message}") from exc
    except (URLError, TimeoutError, ConnectionError) as exc:
        raise RuntimeError(
            "Shaker did not respond. Start Studio or check SHAKER_URL in the ComfyUI environment."
        ) from exc


def _audio(data, normalize):
    with wave.open(io.BytesIO(data)) as wav:
        if wav.getsampwidth() != 3 or wav.getnchannels() not in (1, 2):
            raise ValueError("Expected 24-bit mono or stereo PCM from Shaker")
        channels, rate = wav.getnchannels(), wav.getframerate()
        raw = wav.readframes(wav.getnframes())
    # Interleaved little-endian signed 24-bit PCM, with sign extension.
    b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
    pcm = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
    samples = ((pcm << 8) >> 8).astype(np.float32) / 8388608.0
    peak = float(np.abs(samples).max())
    gain = 0.8 / peak if normalize and peak else 1.0
    samples *= gain
    tensor = torch.from_numpy(samples.reshape(-1, channels).T.copy()).unsqueeze(0)
    return {"waveform": tensor, "sample_rate": rate}, gain


def _fields(value, name):
    try:
        fields = json.loads(value.strip() or "{}")
    except ValueError as exc:
        raise ValueError(f"Invalid {name} JSON: {exc}") from exc
    if not isinstance(fields, dict) or any(
        type(v) not in (int, float) for v in fields.values()
    ):
        raise ValueError(f"{name} must be a JSON object of numeric values")
    return fields


class Node:
    CATEGORY = "audio/Shaker"
    FUNCTION = "run"


class Material(Node):
    RETURN_TYPES = ("SHAKER_MATERIAL",)
    RETURN_NAMES = ("material",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "material_id": (
                    "STRING",
                    {
                        "default": "brass",
                        "tooltip": "Built-in or installed Shaker material ID, e.g. oak.",
                    },
                ),
                "properties_json": (
                    "STRING",
                    {
                        "default": "{}",
                        "tooltip": "Optional override with young_gpa, density_kg_m3 and loss together.",
                    },
                ),
            }
        }

    def run(self, material_id, properties_json):
        settings = {"material": material_id.strip()}
        props = _fields(properties_json, "Properties")
        if props:
            if set(props) != {"young_gpa", "density_kg_m3", "loss"}:
                raise ValueError(
                    "Supply young_gpa, density_kg_m3 and loss together or use {}"
                )
            settings["properties"] = props
        return (settings,)


class Object(Node):
    RETURN_TYPES = ("SHAKER_OBJECT",)
    RETURN_NAMES = ("object",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "material": ("SHAKER_MATERIAL",),
                "preset": (
                    [
                        "bar",
                        "board",
                        "bowl",
                        "bottle",
                        "pipe",
                        "tile",
                        "case",
                        "cup",
                        "bell",
                        "brick",
                        "pane",
                        "pot",
                        "disc",
                        "carton",
                    ],
                ),
                "size_mm": (
                    "FLOAT",
                    {
                        "default": 380.0,
                        "min": 20.0,
                        "max": 2000.0,
                        "step": 1.0,
                        "tooltip": "Longest side in millimetres.",
                    },
                ),
            }
        }

    def run(self, material, preset, size_mm):
        return ({"preset": preset, "set": {**material, "size_mm": size_mm}},)


class Interaction(Node):
    RETURN_TYPES = ("SHAKER_INTERACTION",)
    RETURN_NAMES = ("interaction",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "action": (
                    [
                        "rod",
                        "mallet",
                        "knuckle",
                        "peg",
                        "step",
                        "gait",
                        "latch",
                        "floor",
                        "drop",
                        "rattle",
                        "roll",
                        "rub",
                        "scrape",
                    ],
                ),
                "speed_m_s": (
                    "FLOAT",
                    {"default": 0.65, "min": 0.05, "max": 4.0, "step": 0.05},
                ),
                "controls_json": (
                    "STRING",
                    {
                        "default": "{}",
                        "tooltip": 'Overrides for this action, e.g. {"load_n":10} for scrape.',
                    },
                ),
            }
        }

    def run(self, action, speed_m_s, controls_json):
        controls = _fields(controls_json, "Controls")
        return (
            {"striker": action, "speed": speed_m_s, "contacts": {action: controls}},
        )


class Environment(Node):
    RETURN_TYPES = ("SHAKER_ENVIRONMENT",)
    RETURN_NAMES = ("environment",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "room": (["Studio", "Kitchen", "Glass hall", "Outdoors", "dry"],),
                "spacing_cm": (
                    "FLOAT",
                    {
                        "default": 18.0,
                        "min": 0.0,
                        "max": 100.0,
                        "step": 1.0,
                        "tooltip": "0 for mono, 1–100 for stereo. Dry is always mono.",
                    },
                ),
                "facing_deg": (
                    "FLOAT",
                    {"default": 180.0, "min": 0.0, "max": 360.0, "step": 1.0},
                ),
            }
        }

    def run(self, room, spacing_cm, facing_deg):
        return ({"room": room, "spacing_cm": spacing_cm, "facing_deg": facing_deg},)


class Render(Node):
    RETURN_TYPES = ("AUDIO", "STRING", "STRING")
    RETURN_NAMES = ("audio", "recipe_json", "diagnostics_json")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "object": ("SHAKER_OBJECT",),
                "interaction": ("SHAKER_INTERACTION",),
                "environment": ("SHAKER_ENVIRONMENT",),
                "normalize": (
                    "BOOLEAN",
                    {
                        "default": True,
                        "tooltip": "Peak-match both channels together to 0.8. Disable for physical levels.",
                    },
                ),
            }
        }

    def run(self, object, interaction, environment, normalize):
        design = {
            "preset": object["preset"],
            "set": {**object["set"], **interaction},
            "room": environment["room"],
        }
        recipe = json.loads(_post("recipe", design)[0])
        if recipe.get("room") and environment["spacing_cm"]:
            recipe["room"]["stereo"] = {
                k: environment[k] for k in ("spacing_cm", "facing_deg")
            }
        wav, info = _post("render", {"recipe": recipe})
        audio, gain = _audio(wav, normalize)
        info["comfy_gain"] = gain
        return audio, json.dumps(recipe), json.dumps(info)


NODE_CLASS_MAPPINGS = {
    "ShakerMaterial": Material,
    "ShakerObject": Object,
    "ShakerInteraction": Interaction,
    "ShakerEnvironment": Environment,
    "ShakerRender": Render,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    key: "Shaker " + cls.__name__ for key, cls in NODE_CLASS_MAPPINGS.items()
}
