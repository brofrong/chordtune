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


def _peaks(act: np.ndarray, threshold: float = 0.4) -> np.ndarray:
    mid = act[1:-1]
    return 1 + np.flatnonzero((mid >= threshold) & (mid >= act[:-2]) & (mid > act[2:]))


def _period(peaks: np.ndarray, fps: float) -> float | None:
    """The beat length, in frames, that covers most of the song."""
    gaps = np.diff(peaks).astype(float)
    gaps = gaps[(gaps > 0.2 * fps) & (gaps < 2.0 * fps)]
    if len(gaps) < 6:
        return None
    # Weighted by time: a passage tracked at double speed has twice the beats, not more music.
    near = np.abs(np.log(gaps[:, None] / gaps[None, :])) < 0.09
    best = int(np.argmax(near @ gaps))
    return float(np.average(gaps[near[best]], weights=gaps[near[best]]))


def track_beats(beat: np.ndarray, down: np.ndarray, fps: float) -> np.ndarray:
    """Beat times from activations: the best evenly paced path in one tempo octave.

    The network's own peaks are right almost everywhere, but it may switch to half or double time
    in quiet passages and skip beats in breaks. Here every step has to stay near the local tempo.
    """
    n = len(beat)
    peaks = _peaks(beat)
    period = _period(peaks, fps)
    if period is None:
        return np.array([])
    first, last = max(int(peaks[0]) - 2, 0), min(int(peaks[-1]) + 3, n)
    # Local tempo: the median of nearby gaps in the chosen octave, which follows a live player.
    gaps, at = np.diff(peaks).astype(float), (peaks[1:] + peaks[:-1]) / 2
    ok = np.abs(np.log(gaps / period)) < 0.3
    knots = np.arange(first, last + 1, max(int(2 * fps), 1))
    local = []
    for k in knots:
        near = gaps[ok & (np.abs(at - k) < 6 * fps)]
        local.append(np.median(near) if len(near) >= 4 else np.nan)
    local = np.array(local)
    known = ~np.isnan(local)
    pace = (
        np.interp(np.arange(n), knots[known], local[known]) if known.any() else np.full(n, period)
    )

    gain = 2.0 * beat + 0.8 * down - 0.2
    score, back = np.full(n, -np.inf), np.full(n, -1)
    for t in range(first, last):
        score[t] = gain[t] - 0.02 * (t - first) / fps  # start early rather than late
        lo, hi = max(first, t - int(1.45 * pace[t])), t - int(np.ceil(0.68 * pace[t]))
        if hi < lo:
            continue
        steps = t - np.arange(lo, hi + 1)
        value = score[lo : hi + 1] - 45 * np.log(steps / pace[t]) ** 2
        k = int(np.argmax(value))
        if value[k] + gain[t] > score[t]:
            score[t], back[t] = value[k] + gain[t], lo + k
    tail = np.arange(max(first, last - int(1.5 * pace[last - 1])), last)
    t = int(tail[np.argmax(score[tail])])
    path = []
    while t >= 0:
        w = beat[max(0, t - 1) : t + 2]
        shift = float(w @ (np.arange(len(w)) + max(0, t - 1) - t) / w.sum()) if w.sum() > 0.5 else 0
        path.append((t + shift) / fps)
        t = back[t]
    return np.array(path[::-1])


def downbeat_probability(
    down: np.ndarray,
    beats: np.ndarray,
    fps: float,
    change: np.ndarray | None = None,
    change_fps: float = 1.0,
) -> np.ndarray:
    """The network's downbeat probability at each beat, nudged by harmonic change."""

    def at(x, rate, reach):
        c = np.round(beats * rate).astype(int)
        return np.array([x[max(0, i - reach) : i + reach + 1].max(initial=0) for i in c])

    p = np.clip(at(down, fps, 2), 0.02, 0.98)
    if change is None or not len(p):
        return p
    h = at(change, change_fps, 3)
    logit = np.log(p / (1 - p)) + 1.5 * (np.clip(h / (np.percentile(h, 90) + 1e-6), 0, 1) - 0.5)
    return 1 / (1 + np.exp(-logit))


def align_to_harmony(beats: np.ndarray, change: np.ndarray, fps: float) -> np.ndarray:
    """Move passages tracked on the off-beat back onto the beat.

    `change` is the strength of harmonic change per frame. Chords change on beats, so where the
    half-beats collect clearly more of it over several bars, the tracker had the wrong phase.
    """
    if len(beats) < 16:
        return beats

    def at(times):
        c = np.round(times * fps).astype(int)
        return np.array([change[max(0, i - 3) : i + 4].max(initial=0) for i in c])

    half = (beats[1:] + beats[:-1]) / 2
    on, off = at(beats[:-1]), at(half)
    scale = np.percentile(on, 75) + 1e-6
    gain = np.stack([on / scale + 0.15, off / scale])
    switch, n = 4.0, len(half)
    score, back = np.zeros((2, n)), np.zeros((2, n), dtype=int)
    score[:, 0] = gain[:, 0] - [0, switch]
    for i in range(1, n):
        for k in (0, 1):
            stay, move = score[k, i - 1], score[1 - k, i - 1] - switch
            back[k, i] = k if stay >= move else 1 - k
            score[k, i] = max(stay, move) + gain[k, i]
    state = np.empty(n, dtype=int)
    state[-1] = int(np.argmax(score[:, -1]))
    for i in range(n - 1, 0, -1):
        state[i - 1] = back[state[i], i]
    if not state.any():
        return beats
    out = [half[i] if state[i] else beats[i] for i in range(n)]
    if not state[-1]:
        out.append(beats[-1])
    # A switch leaves one step of half or one and a half beats; spread it over its neighbours.
    out = np.array(out)
    for i in np.flatnonzero(np.diff(state)):
        lo, hi = max(0, i - 3), min(len(out) - 1, i + 4)
        out[lo : hi + 1] = np.linspace(out[lo], out[hi], hi - lo + 1)
    return out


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


def track_bars(downbeat_prob: np.ndarray, meters=(3, 4), jump_cost: float = 10.0):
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


def undo_excursions(downs: list[int], meter: int, longest: int = 12) -> list[int]:
    """A beat is added and a few bars later taken away again: the tracker was led astray, for
    instance by phrases sung before the bar line. Real songs hardly ever do that."""
    out = list(downs)
    odd = [i for i in range(len(out) - 1) if out[i + 1] - out[i] != meter]
    k = 0
    while k + 1 < len(odd):
        a, b = odd[k], odd[k + 1]
        span = out[b + 1] - out[a]
        if b - a <= longest and span % meter == 0:
            fixed = list(range(out[a], out[b + 1], meter))
            out[a : b + 1] = fixed
            shift = len(fixed) - (b + 1 - a)
            odd = [i + shift if i > b else i for i in odd]
            k += 2
        else:
            k += 1
    return out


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
    """`downbeat_prob[i]` belongs to `beats[i]`."""
    raw = np.asarray(beats, dtype=float)
    warnings: list[str] = []
    if len(raw) < 8:
        warnings.append("Ритм не распознан: сетка долей условная, 120 ударов в минуту")
        grid = np.arange(0, max(duration, 2) + 0.5, 0.5)
        return Grid(grid, list(range(0, len(grid), 4)), "4/4", warnings)
    prob = np.asarray(downbeat_prob, dtype=float)
    meter, downs = track_bars(prob, meters=(2, 3, 4))
    if meter == 2:  # two-beat bars are written as 4/4 (or become 6/8 below)
        meter2_downs = downs
        # Which half of the bar comes first is a close call here, so it is made once per song.
        meter, downs = track_bars(prob, meters=(4,), jump_cost=60)
    else:
        meter2_downs = None
    downs = undo_excursions(downs, meter)
    full, before = cover(smooth(raw), duration)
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
