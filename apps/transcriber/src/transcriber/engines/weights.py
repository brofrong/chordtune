"""Downloads model weights into the cache and checks them. Nothing is stored in the repository."""

from __future__ import annotations

import hashlib
from pathlib import Path

from .. import config

HF = "https://huggingface.co/{repo}/resolve/{rev}/{file}"
FILES = {
    "bsroformer/BS-Rofo-SW-Fixed.ckpt": (
        "koidn/BS-RoFormer-SW-6stem",
        "BS-Rofo-SW-Fixed.ckpt",
        "24e7d35ee9c64415673d3fd33e06a67cac2c103c5df6267ba1576459c775916e",
    ),
    "hrt/guitar-gaps.pth": ("xavriley/midi-transcription-models", "guitar-gaps.pth", None),
    "hrt/guitar-fl.pth": ("xavriley/midi-transcription-models", "guitar-fl.pth", None),
    "hrt/piano.pth": ("xavriley/midi-transcription-models", "piano.pth", None),
    "hrt/filobass_20000_iterations.pth": (
        "xavriley/midi-transcription-models",
        "filobass_20000_iterations.pth",
        None,
    ),
}


def fetch(name: str) -> Path:
    path = config.MODELS / name
    if path.exists():
        return path
    import requests

    repo, file, digest = FILES[name]
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    sha = hashlib.sha256()
    with requests.get(HF.format(repo=repo, rev="main", file=file), stream=True, timeout=60) as r:
        r.raise_for_status()
        with part.open("wb") as f:
            for block in r.iter_content(1 << 20):
                sha.update(block)
                f.write(block)
    if digest and sha.hexdigest() != digest:
        part.unlink()
        raise RuntimeError(f"Checksum mismatch for {name}")
    part.rename(path)
    return path
