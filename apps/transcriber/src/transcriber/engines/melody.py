"""Sung melody as notes: Spotify Basic Pitch (Apache-2.0) through ONNX Runtime."""

from __future__ import annotations

import tempfile
from pathlib import Path

import numpy as np


def transcribe(mono16: np.ndarray, onset: float = 0.5, frame: float = 0.3) -> list[dict]:
    import basic_pitch
    import soundfile as sf
    from basic_pitch.inference import predict

    model = Path(basic_pitch.__file__).parent / "saved_models" / "icassp_2022" / "nmp.onnx"
    with tempfile.TemporaryDirectory(prefix="transcriber-") as tmp:
        path = Path(tmp) / "voice.wav"
        sf.write(path, mono16, 16000)
        _, _, events = predict(
            path,
            str(model),
            onset_threshold=onset,
            frame_threshold=frame,
            minimum_note_length=90,
            minimum_frequency=65,
            maximum_frequency=1400,
        )
    return [
        {"start": float(a), "end": float(b), "pitch": int(p), "velocity": float(v)}
        for a, b, p, v, _ in sorted(events)
    ]
