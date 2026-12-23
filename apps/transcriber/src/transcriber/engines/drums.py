"""Drum onsets in five classes from the drum stem: ADTOF Frame RNN (weights CC BY-NC-SA 4.0)."""

from __future__ import annotations

import numpy as np

KICK, SNARE, TOM, HAT, CRASH, RIDE = 36, 38, 47, 42, 49, 51
_CLASSES = (KICK, SNARE, TOM, HAT, CRASH)
_THRESHOLDS = (0.22, 0.24, 0.32, 0.22, 0.30)
FPS = 100


def activations(mono44: np.ndarray) -> np.ndarray:
    """(T, 5) onset activations."""
    import torch
    from adtof_pytorch import (
        calculate_n_bins,
        create_frame_rnn_model,
        get_default_weights_path,
        load_pytorch_weights,
    )
    from adtof_pytorch.audio import create_adtof_processor

    model = create_frame_rnn_model(calculate_n_bins())
    model = load_pytorch_weights(model, get_default_weights_path(), strict=False)
    model.eval()
    proc = create_adtof_processor()
    x = proc.apply_filterbank(proc.compute_stft(mono44.astype(np.float32))).T[None, :, :, None]
    with torch.inference_mode():
        return model(torch.from_numpy(np.ascontiguousarray(x))).numpy()[0]


def decode(act: np.ndarray) -> list[dict]:
    from adtof_pytorch.post_processing import PeakPicker

    peaks = PeakPicker(thresholds=_THRESHOLDS, fps=FPS).pick(act, labels=_CLASSES)[0]
    out = []
    for pitch, times in peaks.items():
        column = act[:, _CLASSES.index(pitch)]
        for t in times:
            level = float(column[round(t * FPS)])
            out.append({"start": t, "end": t + 0.1, "pitch": pitch, "velocity": level})
    return ride(sorted(out, key=lambda n: (n["start"], n["pitch"])))


def ride(notes: list[dict]) -> list[dict]:
    """The model has one cymbal class. A cymbal that keeps time is a ride, single hits crash."""
    hits = [n for n in notes if n["pitch"] == CRASH]
    times = np.array([n["start"] for n in hits])
    for i, n in enumerate(hits):
        near = np.sum(np.abs(times - times[i]) < 1.3) - 1
        if near >= 4:
            n["pitch"] = RIDE
    return notes
