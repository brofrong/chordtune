"""Six stems: bass, drums, other, vocals, guitar, piano."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable

import numpy as np

from .. import config
from .weights import fetch

log = logging.getLogger("transcriber")
STEMS = ("vocals", "guitar", "bass", "drums", "piano", "other")
_ORDER = ("bass", "drums", "other", "vocals", "guitar", "piano")  # of the checkpoint
_CHUNK = 588800  # 13.35 s, as trained


def separate(mix: np.ndarray, progress: Callable[[float], None] = lambda _: None) -> dict:
    """(samples, 2) at 44.1 kHz to {stem: (samples, 2)}."""
    if config.separator() == "htdemucs_6s":
        return _demucs(mix)
    return _roformer(mix, progress)


def _roformer(mix: np.ndarray, progress) -> dict:
    import torch
    from bs_roformer import BSRoformer

    device = config.device()
    model = BSRoformer(
        dim=256,
        depth=12,
        stereo=True,
        num_stems=6,
        time_transformer_depth=1,
        freq_transformer_depth=1,
        dim_head=64,
        heads=8,
        flash_attn=True,
        dim_freqs_in=1025,
        stft_n_fft=2048,
        stft_hop_length=512,
        stft_win_length=2048,
        stft_normalized=False,
        mask_estimator_depth=2,
    )
    path = fetch("bsroformer/BS-Rofo-SW-Fixed.ckpt")
    state = torch.load(path, map_location="cpu", weights_only=True)
    model.load_state_dict(state.get("state_dict", state) if isinstance(state, dict) else state)
    model.to(device).eval()
    if device == "mps":
        _short_commands(model)

    # Reflect half a chunk at both ends so that every sample is covered twice.
    pad = _CHUNK // 2
    padded = np.pad(
        mix.T, ((0, 0), (pad, pad)), mode="reflect" if mix.shape[0] > pad else "constant"
    )
    n = padded.shape[1]
    step = _CHUNK // 2
    starts = list(range(0, max(n - _CHUNK, 0) + step, step))
    window = np.hanning(_CHUNK + 1)[:-1].astype(np.float32)
    out = np.zeros((6, 2, n), dtype=np.float32)
    weight = np.zeros(n, dtype=np.float32)
    with torch.inference_mode():
        for k, s in enumerate(starts):
            part = padded[:, s : s + _CHUNK]
            size = part.shape[1]
            if size < _CHUNK:
                part = np.pad(part, ((0, 0), (0, _CHUNK - size)))
            x = torch.from_numpy(np.ascontiguousarray(part, dtype=np.float32))[None].to(device)
            y = _forward(model, x)
            out[:, :, s : s + size] += y[:, :, :size] * window[:size]
            weight[s : s + size] += window[:size]
            progress((k + 1) / len(starts))
    out /= np.maximum(weight, 1e-3)
    out = out[:, :, pad : pad + len(mix)]
    del model
    free()
    return {name: out[i].T.copy() for i, name in enumerate(_ORDER)}


def _short_commands(model) -> None:
    """macOS kills GPU work that holds up the screen, so submit it layer by layer."""
    import torch

    for layer in model.layers:
        layer[-1].register_forward_hook(lambda *_: torch.mps.synchronize())


def _forward(model, x) -> np.ndarray:
    """One chunk. A GPU failure is retried, then the chunk is computed on the CPU."""
    for attempt in range(3):
        try:
            return model(x)[0].float().cpu().numpy()
        except RuntimeError as e:
            log.warning("GPU chunk failed (attempt %d): %s", attempt + 1, str(e)[:200])
            time.sleep(2 * (attempt + 1))
    device = x.device
    y = model.cpu()(x.cpu())[0].float().numpy()
    model.to(device)
    return y


def _demucs(mix: np.ndarray) -> dict:
    import os

    import torch

    os.environ.setdefault("TORCH_HOME", str(config.MODELS / "torch"))
    from demucs_infer.apply import apply_model
    from demucs_infer.pretrained import get_model

    model = get_model("htdemucs_6s")
    model.eval()
    x = torch.from_numpy(mix.T.copy())
    ref = x.mean(0)
    x = (x - ref.mean()) / (ref.std() + 1e-8)
    y = apply_model(model, x[None], device=config.device(), shifts=1, overlap=0.25)[0]
    y = (y * ref.std() + ref.mean()).cpu().numpy()
    return {name: y[i].T.copy() for i, name in enumerate(model.sources)}


def free() -> None:
    import gc

    import torch

    gc.collect()
    if torch.backends.mps.is_available():
        torch.mps.empty_cache()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
