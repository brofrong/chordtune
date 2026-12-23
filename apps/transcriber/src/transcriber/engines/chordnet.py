"""Frame-wise chord probabilities from the ISMIR 2019 large-vocabulary ensemble (lv-chordia, MIT).

The package decodes chords with its own HMM. Here only the networks are used: the decoding happens
on our beat grid, see transcriber.chords.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

RATE, HOP = 22050, 512
FPS = RATE / HOP


def probabilities(mono22: np.ndarray, models: int = 5) -> list[np.ndarray]:
    """[triad (T, 74), bass (T, 13), seventh (T, 12, k) or (T, k), ninth, eleventh, thirteenth]"""
    import librosa
    import torch
    from lv_chordia.chord_recognition import MODEL_NAMES
    from lv_chordia.chordnet_ismir_naive import ChordNet
    from lv_chordia.mir.common import CACHE_DATA_PATH

    cqt = np.abs(
        librosa.hybrid_cqt(
            mono22,
            sr=RATE,
            bins_per_octave=36,
            fmin=librosa.note_to_hz("F#0"),
            n_bins=288,
            tuning=None,
            hop_length=HOP,
        ).T
    ).astype(np.float32)
    x = torch.from_numpy(cqt)
    total = None
    for name in MODEL_NAMES[:models]:
        net = ChordNet(None)
        # The checkpoints predate the zip format, which weights_only cannot read. They ship inside
        # the pinned package, so unpickling them is no riskier than importing it.
        path = Path(CACHE_DATA_PATH) / f"{name}.sdict"
        net.load_state_dict(torch.load(path, map_location="cpu", weights_only=False)["net"])
        net.eval()
        with torch.inference_mode():
            out = net.inference(x)
        total = list(out) if total is None else [a + b for a, b in zip(total, out)]
    return [t / models for t in total]
