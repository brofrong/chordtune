"""Beat and downbeat activations from Beat This! (MIT)."""

from __future__ import annotations

import numpy as np

from .. import config

FPS = 50


def activations(mono22: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Per-frame beat and downbeat probabilities for mono audio at 22.05 kHz."""
    import os

    os.environ.setdefault("TORCH_HOME", str(config.MODELS / "torch"))
    from beat_this.inference import Audio2Frames

    beat, down = Audio2Frames(checkpoint_path="final0", device="cpu")(mono22, 22050)
    return (beat.sigmoid().numpy(), down.sigmoid().numpy())


def pick(beat: np.ndarray, down: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Beat times (sub-frame) and the downbeat probability at each of them."""
    n = len(beat)
    times, probs = [], []
    for i in range(n):
        lo, hi = max(0, i - 3), min(n, i + 4)
        if beat[i] < 0.5 or beat[i] < beat[lo:hi].max() or (i and beat[i] == beat[i - 1]):
            continue
        w = beat[max(0, i - 1) : min(n, i + 2)]
        centre = float(np.sum(w * np.arange(max(0, i - 1), max(0, i - 1) + len(w))) / w.sum())
        times.append(centre / FPS)
        probs.append(float(down[max(0, i - 2) : i + 3].max()))
    return np.array(times), np.array(probs)
