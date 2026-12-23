"""Chord decoding on the beat grid."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .grid import Grid
from .models import Chord
from .theory import QUALITIES, ChordName, estimate_key, parse, render, spelling

# Heads of the network: triad types and what the seventh and ninth outputs mean.
TRIADS = {"maj": 1, "min": 2, "sus4": 3, "sus2": 4, "dim": 5, "aug": 6}
_STRUCTURE = {  # quality: (triad, seventh, ninth); None means "do not care"
    "": ("maj", 0, 0),
    "m": ("min", 0, 0),
    "7": ("maj", 2, None),
    "m7": ("min", 2, None),
    "maj7": ("maj", 1, None),
    "sus4": ("sus4", 0, None),
    "sus2": ("sus2", 0, None),
    "7sus4": ("sus4", 2, None),
    "add9": ("maj", 0, 1),
    "dim": ("dim", 0, None),
    "m7b5": ("dim", 2, None),
    "dim7": ("dim", 3, None),
    "aug": ("aug", 0, None),
}
# Entering a rarer chord costs more: a song sheet should not switch to Am7 on weak evidence.
_ENTRY = {"": 0, "m": 0, "7": 6, "m7": 6, "maj7": 6, "sus4": 6, "sus2": 7, "7sus4": 9}
_ENTRY |= {"add9": 9, "dim": 9, "m7b5": 11, "dim7": 11, "aug": 14}
_SLASH = 7.0
BASS_WEIGHT = 14.0
_CHANGE = {"bar": 12.0, "half": 24.0, "beat": 45.0}


@dataclass(frozen=True)
class State:
    chord: ChordName | None
    entry: float


def states() -> list[State]:
    out = [State(None, 4.0)]
    for quality in _STRUCTURE:
        for root in range(12):
            out.append(State(ChordName(root, quality), _ENTRY[quality]))
            if quality in ("", "m"):
                for bass in (QUALITIES[quality][1], 7):
                    slash = ChordName(root, quality, (root + bass) % 12)
                    out.append(State(slash, _ENTRY[quality] + _SLASH))
    return out


def frame_scores(probs: list[np.ndarray], vocabulary: list[State]) -> np.ndarray:
    """Log-probability of every state in every frame, (T, states)."""
    logs = [np.log(np.clip(p, 1e-4, 1)) for p in probs]
    triad, bass, seventh, ninth = logs[:4]
    out = np.empty((len(triad), len(vocabulary)))
    for i, state in enumerate(vocabulary):
        c = state.chord
        if c is None:
            out[:, i] = triad[:, 0] + bass[:, 0]
            continue
        kind, sev, nine = _STRUCTURE[c.quality]
        s = triad[:, (TRIADS[kind] - 1) * 12 + c.root + 1].copy()
        s += bass[:, (c.root if c.bass is None else c.bass) + 1]
        if sev is not None:
            s += seventh[:, sev]
        if nine is not None:
            s += ninth[:, nine]
        out[:, i] = s
    return out


def beat_scores(frames: np.ndarray, fps: float, grid: Grid) -> np.ndarray:
    """Sum of frame scores per beat, scaled to 20 frames so that tempo does not matter."""
    edges = np.clip(np.round(grid.beats * fps).astype(int), 0, len(frames))
    total = np.concatenate([np.zeros((1, frames.shape[1])), np.cumsum(frames, axis=0)])
    n = np.maximum(edges[1:] - edges[:-1], 1)
    return (total[edges[1:]] - total[edges[:-1]]) / n[:, None] * 20


def harmonic_change(probs: list[np.ndarray], fps: float, window: float = 0.25) -> np.ndarray:
    """How much the harmony of the next quarter second differs from the last one, per frame."""
    p = np.concatenate([probs[0], 0.5 * probs[1]], axis=1)
    n, k = len(p), max(1, int(window * fps))
    total = np.concatenate([np.zeros((1, p.shape[1])), np.cumsum(p, axis=0)])
    out = np.zeros(n)
    if n > 2 * k:
        i = np.arange(k, n - k)
        out[k : n - k] = np.abs(total[i + k] - 2 * total[i] + total[i - k]).sum(axis=1) / k / 2
    return out


def borrow(score: np.ndarray, probs, fps: float, grid: Grid, weight: float = 0.5) -> np.ndarray:
    """Average each beat with the same place in similar passages.

    Songs repeat: a chord that is faint in one round of the loop is usually clear in another.
    """
    n = len(score)
    edges = np.clip(np.round(grid.beats * fps).astype(int), 0, len(probs[0]))
    raw = np.concatenate([probs[0], probs[1]], axis=1)
    total = np.concatenate([np.zeros((1, raw.shape[1])), np.cumsum(raw, axis=0)])
    x = (total[edges[1:]] - total[edges[:-1]]) / np.maximum(np.diff(edges), 1)[:, None]
    x = np.sqrt(np.maximum(x, 0))
    x /= np.linalg.norm(x, axis=1, keepdims=True) + 1e-9
    sim = x @ x.T
    # Similarity of the surroundings: eight beats either way along the diagonal.
    reach, near, count = 8, np.zeros((n, n)), np.zeros((n, n))
    for o in range(-reach, reach + 1):
        a, b = max(0, -o), min(n, n - o)
        near[a:b, a:b] += sim[a + o : b + o, a + o : b + o]
        count[a:b, a:b] += 1
    near /= count
    place = np.full(n, -1)
    for a, b in grid.bars():
        place[a : min(b, n)] = np.arange(min(b, n) - a)
    near[place[:, None] != place[None, :]] = 0
    np.fill_diagonal(near, 0)
    out = score.copy()
    for i in range(n):
        best = np.argsort(-near[i])[:8]
        best = best[near[i, best] > 0.8]
        if len(best) >= 2:
            out[i] = (1 - weight) * score[i] + weight * score[best].mean(axis=0)
    return out


def change_costs(grid: Grid) -> np.ndarray:
    """Cost of changing the chord at each beat: cheap at bar lines, dear in between."""
    n = len(grid.beats) - 1
    cost = np.full(n, _CHANGE["beat"])
    per_bar = grid.beats_per_bar
    for a, b in grid.bars():
        if a < n:
            cost[a] = _CHANGE["bar"]
        if per_bar in (4, 6) and b - a == per_bar and a + per_bar // 2 < n:
            cost[a + per_bar // 2] = _CHANGE["half"]
    return cost


def viterbi(score: np.ndarray, change: np.ndarray, entry: np.ndarray) -> np.ndarray:
    n, k = score.shape
    dp = score[0] - entry
    back = np.zeros((n, k), dtype=int)
    for i in range(1, n):
        best = int(np.argmax(dp))
        moved = dp[best] - change[i] - entry
        stay = dp >= moved
        back[i] = np.where(stay, np.arange(k), best)
        dp = np.where(stay, dp, moved) + score[i]
    path = np.empty(n, dtype=int)
    path[-1] = int(np.argmax(dp))
    for i in range(n - 1, 0, -1):
        path[i - 1] = back[i, path[i]]
    return path


def bass_evidence(notes: list[dict], grid: Grid, vocabulary: list[State]) -> np.ndarray:
    """Per beat and state: does the bass guitar play the note this chord has at the bottom?"""
    n = len(grid.beats) - 1
    share = np.zeros((n, 12))
    for note in notes:
        s, e = (float(x) for x in grid.to_beat([note["start"], note["end"]]))
        for i in range(max(0, int(s)), min(n, int(np.ceil(e)))):
            share[i, note["pitch"] % 12] += max(0.0, min(e, i + 1) - max(s, i))
    share = np.minimum(share, 1)
    out = np.zeros((n, len(vocabulary)))
    for j, state in enumerate(vocabulary):
        c = state.chord
        if c is None:
            continue
        tones = sorted(c.pitches)
        bottom = c.root if c.bass is None else c.bass
        foreign = share.sum(axis=1) - share[:, tones].sum(axis=1)
        out[:, j] = share[:, bottom] - 1.5 * foreign
    return out


def decode(
    probs: list[np.ndarray],
    fps: float,
    grid: Grid,
    bass: list[dict] | None = None,
    silent: np.ndarray | None = None,
    pitch_weights: np.ndarray | None = None,
) -> tuple[list[Chord], str | None]:
    """Chords on the grid and the key. Beats without harmony are left out.

    `bass`: notes of the bass guitar. `silent`: beats where nothing plays. `pitch_weights`: how long
    each pitch class sounds in the transcribed notes, to settle the key.
    """
    vocabulary = states()
    frames = frame_scores(probs, vocabulary)
    score = beat_scores(frames, fps, grid)
    if bass:
        score += BASS_WEIGHT * bass_evidence(bass, grid, vocabulary)
    score = borrow(score, probs, fps, grid)
    if silent is not None:
        score[silent[: len(score)], 0] += 200
    entry = np.array([s.entry for s in vocabulary])
    path = viterbi(score, change_costs(grid), entry)
    spans = _spans([vocabulary[i].chord for i in path])
    spans = tidy(spans, grid.beats_per_bar)
    return finish(
        spans, grid, lambda c, a, b: _confidence(probs, fps, grid, c, a, b), pitch_weights
    )


def finish(spans, grid: Grid, confidence, pitch_weights=None) -> tuple[list[Chord], str | None]:
    """Name the chords in the spelling of the key they form."""
    named = [(c, float(grid.beats[b] - grid.beats[a])) for c, a, b in spans if c]
    starts = [next((c for c, a, b in spans if a <= bar < b), None) for bar, _ in grid.bars()]
    if not any(starts):
        starts = None
    key = estimate_key(named, pitch_weights, starts) if named else None
    names = spelling(key)
    out = [
        Chord(
            start=round(float(grid.beats[a]), 3),
            end=round(float(grid.beats[b]), 3),
            startBeat=a,
            endBeat=b,
            chord=render(c, names),
            confidence=round(float(confidence(c, a, b)), 3),
        )
        for c, a, b in spans
        if c
    ]
    return out, key


def _spans(path: list[ChordName | None]) -> list[tuple[ChordName | None, int, int]]:
    out, start = [], 0
    for i in range(1, len(path) + 1):
        if i == len(path) or path[i] != path[start]:
            out.append((path[start], start, i))
            start = i
    return out


def tidy(spans, per_bar: int):
    """Fold short variants of the neighbouring chord into it: Am Am7(1 beat) Am -> Am."""
    changed = True
    while changed:
        changed = False
        for i, (c, a, b) in enumerate(spans):
            if c is None or b - a >= per_bar:
                continue
            for j in (i - 1, i + 1):
                if not 0 <= j < len(spans) or spans[j][0] is None:
                    continue
                other, oa, ob = spans[j]
                same = other.root == c.root and "sus" not in (other.family, c.family)
                if same and other.family == c.family and ob - oa >= b - a:
                    lo, hi = min(i, j), max(i, j)
                    spans = spans[:lo] + [(other, min(a, oa), max(b, ob))] + spans[hi + 1 :]
                    changed = True
                    break
            if changed:
                break
    merged = []
    for c, a, b in spans:
        if merged and merged[-1][0] == c and merged[-1][2] == a:
            merged[-1] = (c, merged[-1][1], b)
        else:
            merged.append((c, a, b))
    return merged


def _confidence(probs, fps, grid: Grid, c: ChordName, a: int, b: int) -> float:
    lo, hi = (round(grid.beats[i] * fps) for i in (a, b))
    triad = probs[0][lo : max(hi, lo + 1)]
    if not len(triad):
        return 0.0
    kind = TRIADS[_STRUCTURE[c.quality][0]]
    return float(np.mean(triad[:, (kind - 1) * 12 + c.root + 1]))


def from_notes(notes: list[tuple[float, float, int, float]], grid: Grid):
    """Chords for a MIDI file: template match of sounding pitch classes, then the same Viterbi.

    `notes` are (startBeat, endBeat, pitch, weight). Returns (chords, key).
    """
    n = len(grid.beats) - 1
    chroma, low = np.zeros((n, 12)), np.zeros((n, 12))
    lowest = np.full(n, 999)
    for s, e, pitch, weight in notes:
        for i in range(max(0, int(np.floor(s))), min(n, int(np.ceil(e)))):
            share = min(e, i + 1) - max(s, i)
            if share <= 0.05:
                continue
            chroma[i, pitch % 12] += share * weight
            if share > 0.2 and pitch < lowest[i]:
                lowest[i] = pitch
    for i in np.flatnonzero(lowest < 999):
        low[i, lowest[i] % 12] = 1
    vocabulary = states()
    score = np.zeros((n, len(vocabulary)))
    level = chroma.sum(axis=1)
    norm = chroma / np.maximum(level, 1e-9)[:, None]
    for j, state in enumerate(vocabulary):
        c = state.chord
        if c is None:
            score[:, j] = np.where(level < 0.05, 0.0, -40.0)
            continue
        tones = sorted(c.pitches)
        inside = norm[:, tones].sum(axis=1)
        missing = (norm[:, tones] < 0.04).sum(axis=1)
        bass = low[:, c.root if c.bass is None else c.bass]
        root = norm[:, c.root]
        score[:, j] = np.where(
            level < 0.05, -6.0, 60 * (inside - 1) - 9 * missing + 8 * bass + 6 * root
        )
    entry = np.array([s.entry for s in vocabulary]) * 0.6
    path = viterbi(score, change_costs(grid) * 0.6, entry)
    spans = tidy(_spans([vocabulary[i].chord for i in path]), grid.beats_per_bar)

    def confidence(c: ChordName, a: int, b: int) -> float:
        total = chroma[a:b].sum()
        return float(chroma[a:b][:, sorted(c.pitches)].sum() / total) if total else 0.0

    return finish(spans, grid, confidence, chroma.sum(axis=0))


__all__ = ["decode", "from_notes", "parse"]
