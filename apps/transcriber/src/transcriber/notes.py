"""Clean-up of raw note events and their placement on the beat grid."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .grid import Grid, quantise
from .models import Note
from .theory import parse


@dataclass(frozen=True)
class Rules:
    low: int
    high: int
    polyphony: int
    min_length: float = 0.05
    monophonic: bool = False


RULES = {
    "guitar": Rules(38, 88, 6),  # drop D to the 24th fret
    "bass": Rules(26, 67, 1, 0.06, True),
    "piano": Rules(21, 108, 10),
    "vocals": Rules(36, 88, 1, 0.09, True),
    "other": Rules(21, 108, 6),
}


def clean(raw: list[dict], instrument: str) -> list[dict]:
    """Drop what the instrument cannot play and what is most likely noise."""
    r = RULES[instrument]
    notes = [
        dict(n)
        for n in raw
        if r.low <= n["pitch"] <= r.high and n["end"] - n["start"] >= r.min_length
    ]
    notes.sort(key=lambda n: (n["start"], n["pitch"]))
    notes = _join_repeats(notes)
    if r.monophonic:
        return _monophonic(notes)
    notes = _drop_overtones(notes)
    return _limit(notes, r.polyphony)


def _join_repeats(notes: list[dict]) -> list[dict]:
    """The same pitch cannot sound twice at once; a retrigger within 40 ms is one note."""
    last: dict[int, dict] = {}
    out = []
    for n in notes:
        p = last.get(n["pitch"])
        if p and n["start"] - p["start"] < 0.04:
            p["end"] = max(p["end"], n["end"])
            p["velocity"] = max(p["velocity"], n["velocity"])
            continue
        if p and p["end"] > n["start"]:
            p["end"] = n["start"]
        last[n["pitch"]] = n
        out.append(n)
    return [n for n in out if n["end"] - n["start"] > 0.02]


def _drop_overtones(notes: list[dict]) -> list[dict]:
    """A quiet note an octave, twelfth or two octaves above a louder one struck with it."""
    out = []
    starts = np.array([n["start"] for n in notes])
    for i, n in enumerate(notes):
        lo = np.searchsorted(starts, n["start"] - 0.03)
        hi = np.searchsorted(starts, n["start"] + 0.03)
        ghost = any(
            n["pitch"] - m["pitch"] in (12, 19, 24, 28)
            and n["velocity"] < 0.45 * m["velocity"]
            and n["end"] <= m["end"] + 0.05
            for m in notes[lo:hi]
            if m is not n
        )
        if not ghost:
            out.append(n)
    return out


def _limit(notes: list[dict], polyphony: int) -> list[dict]:
    """At most `polyphony` notes sounding: a new note ends the oldest, a big attack loses its
    quietest."""
    out: list[dict] = []
    active: list[dict] = []
    i = 0
    while i < len(notes):
        j = i
        while j < len(notes) and notes[j]["start"] - notes[i]["start"] < 0.03:
            j += 1
        attack = sorted(notes[i:j], key=lambda n: -n["velocity"])[:polyphony]
        t = notes[i]["start"]
        active = [n for n in active if n["end"] > t + 0.01]
        active.sort(key=lambda n: n["start"])
        while len(active) + len(attack) > polyphony:
            active.pop(0)["end"] = t
        active += attack
        out += attack
        i = j
    out = [n for n in out if n["end"] - n["start"] >= 0.03]
    return sorted(out, key=lambda n: (n["start"], n["pitch"]))


def _monophonic(notes: list[dict]) -> list[dict]:
    """One line: of simultaneous notes keep the strongest, then cut each at the next onset."""
    out: list[dict] = []
    for n in notes:
        if out and n["start"] - out[-1]["start"] < 0.05:
            p = out[-1]
            strength = (n["velocity"] * min(n["end"] - n["start"], 0.5), -n["pitch"])
            if strength > (p["velocity"] * min(p["end"] - p["start"], 0.5), -p["pitch"]):
                out[-1] = {**n, "start": p["start"]}
            continue
        if out and out[-1]["end"] > n["start"]:
            p = out[-1]
            inside = n["end"] <= p["end"] and n["velocity"] < 0.6 * p["velocity"]
            if inside:
                continue
            p["end"] = n["start"]
        out.append(dict(n))
    return out


def apply_loudness(notes: list[dict], env_db: np.ndarray, hop: float) -> list[dict]:
    """Velocity from the stem's level at the attack: the guitar model reports a constant one."""
    if not notes or not len(env_db):
        return notes
    peaks = []
    for n in notes:
        i = int(n["start"] / hop)
        peaks.append(float(env_db[max(0, i - 1) : i + 6].max(initial=-90)))
    top = float(np.percentile(peaks, 95))
    for n, p in zip(notes, peaks):
        n["velocity"] = float(np.clip(1 + (p - top) / 40, 0.1, 1)) * 0.95
    return notes


def drop_silent(notes: list[dict], env_db: np.ndarray, hop: float, below: float = 38) -> list:
    """Notes where the stem is practically silent: leakage from other instruments."""
    if not len(env_db):
        return notes
    floor = max(float(np.percentile(env_db, 95)) - below, -65)
    out = []
    for n in notes:
        i = int(n["start"] / hop)
        if env_db[max(0, i - 1) : i + 6].max(initial=-90) > floor:
            out.append(n)
    return out


def weak_bars(
    raw: list[dict], env_db: np.ndarray, hop: float, grid: Grid, enough: float = 0.5
) -> list[tuple[int, int]]:
    """Bars where the stem sounds but few notes were found, joined into (startBeat, endBeat)."""
    sounding = env_db > float(np.percentile(env_db, 95)) - 20
    covered = np.zeros(len(env_db), dtype=bool)
    for n in raw:
        covered[int(n["start"] / hop) : int(n["end"] / hop) + 1] = True
    out: list[tuple[int, int]] = []
    for a, b in grid.bars():
        lo, hi = (int(float(t) / hop) for t in grid.to_time([a, b]))
        heard = sounding[lo:hi]
        if not len(heard) or heard.mean() < 0.3 or covered[lo:hi][heard].mean() >= enough:
            continue
        if out and out[-1][1] == a:
            out[-1] = (out[-1][0], b)
        else:
            out.append((a, b))
    return out


def fill_weak(
    raw: list[dict], rough: list[dict], weak: list[tuple[int, int]], chords, grid: Grid
) -> list[dict]:
    """In weak bars take the notes of a coarser model that belong to the chord being played."""
    spans = [tuple(float(t) for t in grid.to_time([a, b])) for a, b in weak]

    def inside(n: dict) -> bool:
        return any(a - 0.05 <= n["start"] < b - 0.05 for a, b in spans)

    def fits(n: dict) -> bool:
        t = n["start"] + 0.05
        c = next((c for c in chords if c.start <= t < c.end), None)
        if c is None:
            return False
        name = parse(c.chord)
        return n["pitch"] % 12 in {name.root, *name.pitches}

    out = [n for n in raw if not inside(n)] + [dict(n) for n in rough if inside(n) and fits(n)]
    return sorted(out, key=lambda n: (n["start"], n["pitch"]))


def to_notes(raw: list[dict], grid: Grid) -> list[Note]:
    if not raw:
        return []
    start = np.array([n["start"] for n in raw])
    end = np.array([n["end"] for n in raw])
    qs, qe = quantise(grid, start, end)
    qs = np.maximum(qs, 0)
    seen, out = set(), []
    for n, a, b in zip(raw, qs, qe):
        key = (float(a), n["pitch"])
        if key in seen:  # two notes of one pitch on one grid step
            continue
        seen.add(key)
        out.append(
            Note(
                start=round(float(n["start"]), 3),
                end=round(float(n["end"]), 3),
                startBeat=float(a),
                endBeat=float(max(b, a + 0.25)),
                pitch=int(n["pitch"]),
                velocity=round(float(np.clip(n["velocity"], 0, 1)), 2),
            )
        )
    return out
