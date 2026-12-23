"""Which General MIDI guitar a guitar stem sounds like."""

from __future__ import annotations

import numpy as np

STEEL, CLEAN, OVERDRIVEN, DISTORTED = 25, 27, 29, 30
RATE = 22050


def features(mono: np.ndarray) -> dict[str, float]:
    """`noise`: spectral flatness at 0.3-2 kHz, distortion fills the gaps between harmonics.
    `attack`: dB by which attacks jump out, distortion compresses them.
    `bright`: dB of 2.5-6 kHz against 80-1500 Hz."""
    n, hop = 2048, 1024
    count = (len(mono) - n) // hop
    if count < 20:
        return {"noise": 0.0, "attack": 9.0, "bright": -30.0}
    window = np.hanning(n).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(mono, n)[::hop][:count]
    power = np.concatenate(
        [
            np.abs(np.fft.rfft(part * window)) ** 2
            for part in np.array_split(frames, 1 + count // 512)
        ]
    )
    f = np.fft.rfftfreq(n, 1 / RATE)
    level = 10 * np.log10(power.sum(axis=1) + 1e-9)
    playing = level > np.percentile(level, 95) - 20
    power, level = power[playing], level[playing]
    low = power[:, (f > 300) & (f < 2000)] + 1e-12
    high = power[:, (f > 2500) & (f < 6000)].sum(axis=1)
    body = power[:, (f > 80) & (f < 1500)].sum(axis=1)
    return {
        "noise": float(np.median(np.exp(np.log(low).mean(axis=1)) / low.mean(axis=1))),
        "attack": float(np.percentile(np.diff(level), 95)) if len(level) > 1 else 9.0,
        "bright": float(np.median(10 * np.log10(high / (body + 1e-9) + 1e-9))),
    }


def guitar_program(mono: np.ndarray, band: bool) -> int:
    """`band`: drums play too. When in doubt the guitar is clean."""
    x = features(mono)
    if x["noise"] > 0.055 and x["attack"] < 2.8:
        return DISTORTED if x["bright"] > -10 else OVERDRIVEN
    return CLEAN if band else STEEL
