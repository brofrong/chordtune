"""Notes from an instrument stem: Kong et al. high-resolution CRNN with weights by X. Riley (MIT)."""

from __future__ import annotations

import importlib

import numpy as np

from .. import config
from .weights import fetch

RATE = 16000
SEGMENT = 10 * RATE
FPS = 100
CHECKPOINTS = {
    "guitar": "hrt/guitar-gaps.pth",
    "guitar-fl": "hrt/guitar-fl.pth",
    "piano": "hrt/piano.pth",
    "bass": "hrt/filobass_20000_iterations.pth",
}


def transcribe(
    mono16: np.ndarray,
    kind: str,
    onset: float = 0.3,
    offset: float = 0.3,
    frame: float = 0.1,
) -> list[dict]:
    """[{start, end, pitch, velocity}]"""
    return decode(activations(mono16, kind), onset, offset, frame)


def activations(mono16: np.ndarray, kind: str) -> dict[str, np.ndarray]:
    import torch
    from piano_transcription_inference.models import (
        Note_pedal,
        Regress_onset_offset_frame_velocity_CRNN,
    )

    state = load_checkpoint(fetch(CHECKPOINTS[kind]))
    state = state.get("model", state)
    cls = Note_pedal if "note_model" in state else Regress_onset_offset_frame_velocity_CRNN
    model = cls(frames_per_second=FPS, classes_num=88)
    if "note_model" in state:
        model.note_model.load_state_dict(state["note_model"], strict=False)
        model = model.note_model
    else:
        model.load_state_dict(state, strict=False)
    device = config.device()
    model.to(device).eval()

    n = len(mono16)
    hop = SEGMENT // 2
    padded = np.pad(mono16, (hop // 2, SEGMENT + hop))
    frames = SEGMENT // (RATE // FPS)
    keep = frames // 4
    keys = ("reg_onset_output", "reg_offset_output", "frame_output", "velocity_output")
    parts: dict[str, list[np.ndarray]] = {k: [] for k in keys}
    starts = range(0, n + hop, hop)
    with torch.inference_mode():
        for b in range(0, len(starts), 4):
            batch = np.stack([padded[s : s + SEGMENT] for s in starts[b : b + 4]])
            y = model(torch.from_numpy(batch.astype(np.float32)).to(device))
            for k in keys:
                a = y[k].float().cpu().numpy()[:, :frames]
                parts[k].extend(a[:, keep : keep + frames // 2])
    total = int(np.ceil(n / RATE * FPS)) + 1
    # Every kept window starts a quarter segment in, which is exactly the padding in front.
    return {k: np.concatenate(v)[:total] for k, v in parts.items()}


def decode(act: dict, onset: float, offset: float, frame: float) -> list[dict]:
    from piano_transcription_inference.utilities import RegressionPostProcessor

    post = RegressionPostProcessor(
        FPS,
        classes_num=88,
        onset_threshold=onset,
        offset_threshold=offset,
        frame_threshold=frame,
        pedal_offset_threshold=0.2,
    )
    events, _ = post.output_dict_to_midi_events(dict(act))
    out = []
    for e in events or []:
        out.append(
            {
                "start": float(e["onset_time"]),
                "end": float(max(e["offset_time"], e["onset_time"] + 0.03)),
                "pitch": int(e["midi_note"]),
                "velocity": float(np.clip(e["velocity"] / 127, 0.05, 1)),
            }
        )
    return sorted(out, key=lambda x: (x["start"], x["pitch"]))


def load_checkpoint(path) -> dict:
    """Safe unpickling: these files also hold numpy sampler state, so plain arrays are allowed."""
    import torch

    try:
        multiarray = importlib.import_module("numpy._core.multiarray")
    except ImportError:  # numpy 1.x
        multiarray = importlib.import_module("numpy.core.multiarray")
    allowed = [
        (multiarray._reconstruct, "numpy.core.multiarray._reconstruct"),
        (multiarray.scalar, "numpy.core.multiarray.scalar"),
        np.ndarray,
        np.dtype,
        *{type(np.dtype(t)) for t in "?bBhHiIlLqQfd"},
    ]
    with torch.serialization.safe_globals(allowed):
        return torch.load(path, map_location="cpu", weights_only=True)
