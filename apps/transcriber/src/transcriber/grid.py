"""Beat grid: turns raw beat activations into a continuous grid that covers the whole song."""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field

import numpy as np

SUBDIVISIONS = (4, 3)  # sixteenths and eighth triplets of a quarter-note beat


@dataclass
class Grid:
    beats: np.ndarray
    downbeats: list[int]
    time_signature: str = "4/4"
    warnings: list[str] = field(default_factory=list)

    @property
    def beats_per_bar(self) -> int:
        return int(self.time_signature.split("/")[0])

    @property
    def tempo(self) -> float:
        return float(60 / np.median(np.diff(self.beats)))

    def to_beat(self, t):
        """Seconds to a fractional beat index, extrapolating past both ends."""
        b = self.beats
        t = np.asarray(t, dtype=float)
        out = np.interp(t, b, np.arange(len(b)))
        first, last = b[1] - b[0], b[-1] - b[-2]
        out = np.where(t < b[0], (t - b[0]) / first, out)
        return np.where(t > b[-1], len(b) - 1 + (t - b[-1]) / last, out)

    def to_time(self, beat):
        b = self.beats
        beat = np.asarray(beat, dtype=float)
        out = np.interp(beat, np.arange(len(b)), b)
        out = np.where(beat < 0, b[0] + beat * (b[1] - b[0]), out)
        return np.where(beat > len(b) - 1, b[-1] + (beat - len(b) + 1) * (b[-1] - b[-2]), out)

    def bars(self) -> list[tuple[int, int]]:
        """Beat ranges of the bars, including a pickup bar and the rest after the last downbeat."""
        edges = sorted({0, *self.downbeats, len(self.beats) - 1})
        return list(itertools.pairwise(edges))


def fill_gaps(beats: np.ndarray) -> np.ndarray:
    """Insert beats the tracker missed and drop doubled ones."""
    beats = np.unique(np.asarray(beats, dtype=float))
    if len(beats) < 4:
        return beats
    period = float(np.median(np.diff(beats)))
    keep = [beats[0]]
    for b in beats[1:]:
        if b - keep[-1] >= 0.6 * period:
            keep.append(b)
    beats = np.array(keep)
    gaps = np.diff(beats)
    out = [beats[0]]
    for i, gap in enumerate(gaps):
        near = np.median(gaps[max(0, i - 8) : i + 9])
        n = round(gap / near)
        for k in range(1, n):
            out.append(beats[i] + gap * k / n)
        out.append(beats[i + 1])
    return np.array(out)


def smooth(beats: np.ndarray, reach: int = 4, tolerance: float = 0.03) -> np.ndarray:
    """Remove the tracker's frame rounding (20 ms) with a local line fit; keep real tempo changes."""
    n = len(beats)
    if n < 2 * reach + 1:
        return beats
    out = beats.copy()
    for i in range(n):
        lo = min(max(0, i - reach), n - 2 * reach - 1)
        x = np.arange(lo, lo + 2 * reach + 1)
        slope, icept = np.polyfit(x - i, beats[x], 1)
        if np.max(np.abs(beats[x] - (slope * (x - i) + icept))) < tolerance:
            out[i] = icept
    return out


def cover(beats: np.ndarray, duration: float) -> tuple[np.ndarray, int]:
    """Extend the grid to both ends of the song. Returns the grid and how many beats were prepended."""
    lead = float(np.median(np.diff(beats[:9])))
    tail = float(np.median(np.diff(beats[-9:])))
    before = int(np.floor(beats[0] / lead + 1e-6))
    after = max(0, int(np.ceil((duration - beats[-1]) / tail - 1e-6)))
    pre = beats[0] - lead * np.arange(before, 0, -1)
    post = beats[-1] + tail * np.arange(1, after + 1)
    return np.concatenate([np.maximum(pre, 0), beats, post]), before


def track_bars(downbeat_prob: np.ndarray, meters=(3, 4), jump_cost: float = 6.0):
    """Best bar positions for a sequence of beats, given each beat's downbeat probability.

    A Viterbi path over the position in the bar. It may restart a bar early (an odd bar in the
    song, or a tracker slip), but every restart costs `jump_cost`, so isolated false downbeats do
    not shift the bars.
    """
    p = np.clip(np.asarray(downbeat_prob, dtype=float), 0.02, 0.98)
    on, off = np.log(p), np.log(1 - p)
    n, best = len(p), None
    for m in meters:
        score = np.full((n, m), -np.inf)
        back = np.zeros((n, m), dtype=int)
        emit = np.stack([on] + [off] * (m - 1), axis=1)
        score[0] = emit[0]
        for i in range(1, n):
            score[i, 1:] = score[i - 1, :-1]
            back[i, 1:] = np.arange(m - 1)
            early = int(np.argmax(score[i - 1, :-1])) if m > 1 else 0
            if score[i - 1, m - 1] >= score[i - 1, early] - jump_cost:
                score[i, 0], back[i, 0] = score[i - 1, m - 1], m - 1
            else:
                score[i, 0], back[i, 0] = score[i - 1, early] - jump_cost, early
            score[i] += emit[i]
        pos = np.empty(n, dtype=int)
        pos[-1] = int(np.argmax(score[-1]))
        for i in range(n - 1, 0, -1):
            pos[i - 1] = back[i, pos[i]]
        total = float(score[-1].max())
        if best is None or total > best[0]:
            best = (total, m, np.flatnonzero(pos == 0).tolist())
    return best[1], best[2]


def ternary_share(onset_phases: np.ndarray) -> float:
    """How much of the off-beat onset mass sits on thirds of a beat rather than halves/quarters."""
    x = np.asarray(onset_phases) % 1.0
    thirds = np.exp(-(((np.minimum(np.abs(x - 1 / 3), np.abs(x - 2 / 3))) / 0.045) ** 2)).sum()
    quarters = np.exp(
        -(((np.min(np.abs(x[:, None] - np.array([0.25, 0.5, 0.75])), axis=1)) / 0.045) ** 2)
    ).sum()
    return float(thirds / (thirds + quarters + 1e-9))


def build_grid(
    beats: np.ndarray,
    downbeat_prob: np.ndarray,
    duration: float,
    onsets: np.ndarray | None = None,
) -> Grid:
    """`downbeat_prob[i]` belongs to `beats[i]`; inserted beats get a neutral low value."""
    raw = np.asarray(beats, dtype=float)
    warnings: list[str] = []
    if len(raw) < 8:
        warnings.append("Ритм не распознан: сетка долей условная, 120 ударов в минуту")
        grid = np.arange(0, max(duration, 2) + 0.5, 0.5)
        return Grid(grid, list(range(0, len(grid), 4)), "4/4", warnings)
    filled = fill_gaps(raw)
    prob = np.full(len(filled), 0.05)
    for t, p in zip(raw, np.asarray(downbeat_prob, dtype=float)):
        i = int(np.argmin(np.abs(filled - t)))
        prob[i] = max(prob[i], p)
    meter, downs = track_bars(prob, meters=(2, 3, 4))
    if meter == 2:  # two-beat bars are written as 4/4 (or become 6/8 below)
        meter2_downs = downs
        meter, downs = track_bars(prob, meters=(4,))
    else:
        meter2_downs = None
    filled = smooth(filled)
    full, before = cover(filled, duration)
    signature = f"{meter}/4"

    ternary = False
    if onsets is not None and len(onsets) > 40:
        tmp = Grid(full, [0])
        phase = tmp.to_beat(np.asarray(onsets))
        off = np.abs(phase - np.round(phase)) > 0.12
        ternary = off.sum() > 30 and ternary_share(phase[off]) > 0.7
    if ternary and 60 / np.median(np.diff(full)) < 90:
        # A slow beat in three parts: write it as 6/8 with an entry per eighth.
        thirds = np.concatenate(
            [np.linspace(a, b, 3, endpoint=False) for a, b in itertools.pairwise(full)]
            + [full[-1:]]
        )
        downs = [d * 3 for d in _extend(meter2_downs or downs, before, len(full), 2)]
        return Grid(thirds, downs, "6/8", warnings)
    return Grid(full, _extend(downs, before, len(full), meter), signature, warnings)


def _extend(downs: list[int], before: int, total: int, meter: int) -> list[int]:
    if not downs:
        return list(range(0, total, meter))
    shifted = [d + before for d in downs]
    first = list(range(shifted[0] - meter, -1, -meter))[::-1]
    last = list(range(shifted[-1] + meter, total, meter))
    return first + shifted + last


def quantise(grid: Grid, start: np.ndarray, end: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Snap onsets to sixteenths or triplets, choosing per beat; lengths to at least one step."""
    per_beat = 2 if grid.time_signature == "6/8" else 4
    options = (per_beat,) if per_beat == 2 else SUBDIVISIONS
    s, e = grid.to_beat(start), grid.to_beat(end)
    qs = np.round(s * options[0]) / options[0]
    step = np.full(len(s), 1 / options[0])
    if len(options) > 1 and len(s):
        cell = np.floor(s + 0.08)
        for c in np.unique(cell):
            idx = np.flatnonzero(cell == c)
            straight = np.abs(s[idx] - np.round(s[idx] * 4) / 4)
            triple = np.abs(s[idx] - np.round(s[idx] * 3) / 3)
            # Triplets need clear evidence: at least two notes off the beat, much closer to thirds.
            moved = np.abs(s[idx] - np.round(s[idx])) > 0.12
            if moved.sum() >= 2 and triple.mean() < 0.5 * straight.mean():
                qs[idx] = np.round(s[idx] * 3) / 3
                step[idx] = 1 / 3
    length = np.maximum(np.round((e - qs) / step), 1) * step
    return np.round(qs, 4), np.round(qs + length, 4)
