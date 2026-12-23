"""Paths, limits and engine choices. Everything can be overridden with environment variables."""

from __future__ import annotations

import os
from pathlib import Path


def _cache() -> Path:
    base = os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache"
    return Path(os.environ.get("TRANSCRIBER_CACHE") or Path(base) / "chordtune-transcriber")


CACHE = _cache()
MODELS = CACHE / "models"
DATA = Path(os.environ.get("TRANSCRIBER_DATA") or CACHE / "jobs")

HOST = os.environ.get("TRANSCRIBER_HOST", "127.0.0.1")
PORT = int(os.environ.get("TRANSCRIBER_PORT", "4100"))
TOKEN = os.environ.get("TRANSCRIBER_TOKEN") or None
MAX_BYTES = int(os.environ.get("TRANSCRIBER_MAX_MB", "200")) * 1024 * 1024
MAX_SECONDS = int(os.environ.get("TRANSCRIBER_MAX_SECONDS", "900"))
MAX_QUEUE = int(os.environ.get("TRANSCRIBER_MAX_QUEUE", "50"))

WHISPER = os.environ.get("TRANSCRIBER_WHISPER", "large-v3-turbo")


# Published lyrics are looked up by artist and title. Set to 0 to send nothing out.
LRCLIB = os.environ.get("TRANSCRIBER_LRCLIB", "1") != "0"


def separator() -> str:
    """bsroformer is the best and needs a GPU: on a CPU it takes many times the song's length."""
    chosen = os.environ.get("TRANSCRIBER_SEPARATOR")
    return chosen or ("htdemucs_6s" if device() == "cpu" else "bsroformer")


def device() -> str:
    """Torch device: TRANSCRIBER_DEVICE, or CUDA, Apple GPU, CPU in that order."""
    forced = os.environ.get("TRANSCRIBER_DEVICE")
    if forced:
        return forced
    import torch

    if torch.cuda.is_available():
        return "cuda"
    return "mps" if torch.backends.mps.is_available() else "cpu"
