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
