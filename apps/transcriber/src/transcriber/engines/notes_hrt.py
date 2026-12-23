"""Notes from an instrument stem: Kong et al. high-resolution CRNN with weights by X. Riley (MIT)."""

from __future__ import annotations

import importlib

import numpy as np

from .. import config
from .weights import fetch

RATE = 16000
SEGMENT = 10 * RATE
FPS = 100
SILENCE = 0.003  # peak below -50 dBFS: nothing is played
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
    # Means of two models are better than either: the guitar one is lost in distortion, the jazz
    # double bass one misses soft and repeated notes, the piano one slips an octave now and then.
    share = {"guitar": 0.7, "bass": 0.5}.get(kind, 1.0)
    act = activations(mono16, kind)
    if share < 1:
        other = activations(mono16, "piano")
        act = {k: share * act[k] + (1 - share) * other[k] for k in act}
    if kind == "bass":
        onset, frame = 0.2, 0.05
    return decode(act, onset, offset, frame)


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
    # The recurrent layers run faster on the CPU than on an Apple GPU.
    device = "cuda" if config.device() == "cuda" else "cpu"
    model.to(device).eval()

    n = len(mono16)
    margin = RATE  # context on both sides of the part that is kept
    hop = SEGMENT - 2 * margin
    padded = np.pad(mono16, (margin, SEGMENT))
    size = RATE // FPS
    keep = slice(margin // size, (SEGMENT - margin) // size)
    keys = ("reg_onset_output", "reg_offset_output", "frame_output", "velocity_output")
    starts = range(0, n, hop)
    out = {k: np.zeros((len(starts) * (keep.stop - keep.start), 88), np.float32) for k in keys}
    windows = [(i, padded[s : s + SEGMENT]) for i, s in enumerate(starts)]
    windows = [(i, w) for i, w in windows if np.abs(w).max() > SILENCE]
    with torch.inference_mode():
        for b in range(0, len(windows), 4):
            batch = windows[b : b + 4]
            y = model(
                torch.from_numpy(np.stack([w for _, w in batch]).astype(np.float32)).to(device)
            )
            for k in keys:
                for (i, _), a in zip(batch, y[k].float().cpu().numpy(), strict=True):
                    part = a[keep]
                    out[k][i * len(part) : (i + 1) * len(part)] = part
    return {k: v[: int(np.ceil(n / RATE * FPS)) + 1] for k, v in out.items()}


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
