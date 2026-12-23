"""Pitch classes, chord names, key estimation."""

from __future__ import annotations

import re
from dataclasses import dataclass

import numpy as np

LETTERS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
FIFTHS = ["Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B"]
FIFTHS += ["F#", "C#", "G#", "D#", "A#"]  # line of fifths, C at index 6

# Suffix: intervals from the root. The order is the order of preference between equal fits.
QUALITIES: dict[str, tuple[int, ...]] = {
    "": (0, 4, 7),
    "m": (0, 3, 7),
    "7": (0, 4, 7, 10),
    "m7": (0, 3, 7, 10),
    "maj7": (0, 4, 7, 11),
    "sus4": (0, 5, 7),
    "sus2": (0, 2, 7),
    "7sus4": (0, 5, 7, 10),
    "add9": (0, 2, 4, 7),
    "dim": (0, 3, 6),
    "m7b5": (0, 3, 6, 10),
    "dim7": (0, 3, 6, 9),
    "aug": (0, 4, 8),
}
_CHORD = re.compile(r"^([A-G])([#b]?)([^/]*)(?:/([A-G])([#b]?))?$")


@dataclass(frozen=True)
class ChordName:
    root: int
    quality: str = ""
    bass: int | None = None

    @property
    def minor(self) -> bool:
        return 3 in QUALITIES[self.quality]

    @property
    def pitches(self) -> set[int]:
        return {(self.root + i) % 12 for i in QUALITIES[self.quality]}

    @property
    def family(self) -> str:
        """Major, minor or neither: what decides whether two chords sound like the same one."""
        q = QUALITIES[self.quality]
        if 6 in q and 7 not in q:
            return "dim"
        return "min" if 3 in q else "maj" if 4 in q else "sus"


def parse(name: str) -> ChordName:
    m = _CHORD.match(name)
    if not m or m[3] not in QUALITIES:
        raise ValueError(f"Unknown chord {name!r}")
    bass = pitch_class(m[4] + m[5]) if m[4] else None
    return ChordName(pitch_class(m[1] + m[2]), m[3], bass)


def pitch_class(note: str) -> int:
    return (LETTERS[note[0]] + note.count("#") - note[1:].count("b")) % 12


def spelling(key: str | None) -> list[str]:
    """Note names for the 12 pitch classes that suit the key: Bb in F, A# in B."""
    tonic, minor = (key[:-1], True) if key and key.endswith("m") else (key or "C", False)
    pos = FIFTHS.index(tonic) if tonic in FIFTHS else 6
    centre = pos - 3 if minor else pos  # the relative major
    low = min(max(centre - (3 if minor else 5), 0), 5)
    names = [""] * 12
    for n in FIFTHS[low : low + 12]:
        names[pitch_class(n)] = n
    return names


def render(chord: ChordName, names: list[str]) -> str:
    out = names[chord.root] + chord.quality
    if chord.bass is not None and chord.bass != chord.root:
        out += "/" + names[chord.bass]
    return out


_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
# How well a chord on each degree fits: (semitones from the tonic, family) -> weight.
_DEGREES_MAJOR = {
    (0, "maj"): 1.5, (2, "min"): 1, (4, "min"): 1, (5, "maj"): 1.1, (7, "maj"): 1.2,
    (9, "min"): 1, (10, "maj"): 0.3, (11, "dim"): 0.5, (5, "min"): 0.2, (4, "maj"): 0.2,
    (2, "maj"): 0.2, (0, "sus"): 1, (7, "sus"): 0.9, (5, "sus"): 0.8, (2, "sus"): 0.6,
}  # fmt: skip
_DEGREES_MINOR = {
    (0, "min"): 1.5, (2, "dim"): 0.5, (3, "maj"): 1, (5, "min"): 1.1, (7, "min"): 1,
    (7, "maj"): 1.1, (8, "maj"): 1, (10, "maj"): 1, (5, "maj"): 0.3, (0, "maj"): 0.1,
    (0, "sus"): 1, (7, "sus"): 0.8, (5, "sus"): 0.6, (10, "sus"): 0.6,
}  # fmt: skip


def estimate_key(
    chords: list[tuple[ChordName, float]],
    pitch_weights: np.ndarray | None = None,
    bar_starts: list[ChordName | None] | None = None,
) -> str | None:
    """Key from (chord, duration) pairs, optionally backed by a pitch-class histogram."""
    total = sum(d for _, d in chords)
    if total <= 0 and pitch_weights is None:
        return None
    scores = {}
    for tonic in range(12):
        for minor in (False, True):
            table = _DEGREES_MINOR if minor else _DEGREES_MAJOR
            s = 0.0
            if total > 0:
                s += (
                    sum(d * table.get(((c.root - tonic) % 12, c.family), -0.6) for c, d in chords)
                    / total
                )
                want = "min" if minor else "maj"
                # Songs rest on the tonic: at the end, and at the start of phrases.
                for c, w in ((chords[-1][0], 0.12), (chords[0][0], 0.10)):
                    if c.root == tonic and c.family in (want, "sus"):
                        s += w

                def home(c: ChordName | None) -> bool:
                    return c is not None and c.root == tonic and c.family == want  # noqa: B023

                if bar_starts:
                    s += 0.35 * float(np.mean([home(c) for c in bar_starts if c]))
                    # Em C G D has the notes of G, but the loop starts and rests on Em. Later in the
                    # song a break may shift the phrases, so only the beginning is asked.
                    first = next(i for i, c in enumerate(bar_starts) if c)
                    s += 0.3 * float(np.mean([home(c) for c in bar_starts[first : first + 16 : 4]]))
            if pitch_weights is not None and pitch_weights.sum() > 0:
                profile = np.roll(_MINOR if minor else _MAJOR, tonic)
                s += 0.5 * float(np.corrcoef(profile, pitch_weights)[0, 1])
            scores[(tonic, minor)] = s
    tonic, minor = max(scores, key=scores.get)
    flat_side = {1: "Db", 3: "Eb", 5: "F", 8: "Ab", 10: "Bb"}
    sharp = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    if minor:
        return {10: "Bb", 3: "Eb"}.get(tonic, sharp[tonic]) + "m"
    return flat_side.get(tonic, sharp[tonic])
