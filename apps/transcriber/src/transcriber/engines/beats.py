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

    device = "cuda" if config.device() == "cuda" else "cpu"  # short work: no gain from MPS
    beat, down = Audio2Frames(checkpoint_path="final0", device=device)(mono22, 22050)
    return (beat.sigmoid().cpu().numpy(), down.sigmoid().cpu().numpy())
