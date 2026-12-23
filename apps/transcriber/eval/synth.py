"""Synthetic songs with exact ground truth: MIDI written here, rendered through a SoundFont.

    uv run --group eval python eval/synth.py <outdir> [soundfont.sf2]

Every song gets <name>.wav (mix), <name>.mid and <name>.truth.json (notes, beats, chords).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pretty_midi
import soundfile as sf

RATE = 44100
FONT = Path.home() / ".cache/chordtune-transcriber/soundfonts/GeneralUser.sf2"
OPEN = [40, 45, 50, 55, 59, 64]
SHAPES = {
    "C": [None, 3, 2, 0, 1, 0], "G": [3, 2, 0, 0, 0, 3], "D": [None, None, 0, 2, 3, 2],
    "A": [None, 0, 2, 2, 2, 0], "E": [0, 2, 2, 1, 0, 0], "F": [1, 3, 3, 2, 1, 1],
    "Bm": [None, 2, 4, 4, 3, 2], "Am": [None, 0, 2, 2, 1, 0], "Em": [0, 2, 2, 0, 0, 0],
    "Dm": [None, None, 0, 2, 3, 1], "F#m": [2, 4, 4, 2, 2, 2], "C#m": [None, 4, 6, 6, 5, 4],
    "B7": [None, 2, 1, 2, 0, 2], "A7": [None, 0, 2, 0, 2, 0], "Am7": [None, 0, 2, 0, 1, 0],
    "Dsus4": [None, None, 0, 2, 3, 3], "Cmaj7": [None, 3, 2, 0, 0, 0], "Bb": [None, 1, 3, 3, 3, 1],
    "Gm": [3, 5, 5, 3, 3, 3], "D7": [None, None, 0, 2, 1, 2], "Fmaj7": [None, None, 3, 2, 1, 0],
}  # fmt: skip
ROOTS = {"C": 36, "D": 38, "E": 28, "F": 29, "G": 31, "A": 33, "B": 35}


def shape(chord: str) -> list[int]:
    return [OPEN[i] + f for i, f in enumerate(SHAPES[chord]) if f is not None]


def root(chord: str) -> int:
    return ROOTS[chord[0]] + chord[1:2].count("#") - chord[1:2].count("b")


class Song:
    def __init__(self, name, bpm, beats_per_bar, seed, drift=0.0):
        self.name, self.per_bar = name, beats_per_bar
        self.rng = np.random.default_rng(seed)
        self.bpm, self.drift = bpm, drift
        self.tracks: dict[str, list] = {}
        self.chords: list = []
        self.programs: dict[str, int] = {}

    def lay(self, bars: list[str], lead_in=0.6):
        """`bars`: one chord per bar, or several separated by spaces (equal shares)."""
        self.bars = bars
        n = len(bars) * self.per_bar
        speed = self.bpm * (1 + self.drift * np.sin(np.linspace(0, 5, n + 9)))
        self.beats = lead_in + np.concatenate([[0], np.cumsum(60 / speed)])
        self.end_beat = n
        for i, bar in enumerate(bars):
            names = bar.split()
            for k, c in enumerate(names):
                a = i * self.per_bar + k * self.per_bar / len(names)
                self.chords.append((a, a + self.per_bar / len(names), c))

    def t(self, beat: float) -> float:
        return float(np.interp(beat, np.arange(len(self.beats)), self.beats))

    def add(self, track, program, start, end, pitch, velocity):
        jitter = self.rng.normal(0, 0.005)
        v = int(np.clip(velocity + self.rng.normal(0, 7), 20, 120))
        self.programs[track] = program
        self.tracks.setdefault(track, []).append(
            (max(0, self.t(start) + jitter), self.t(end) + jitter, int(pitch), v)
        )

    def strum(self, program, hits, track="guitar"):
        """hits: (beat in bar, length, velocity, 'd' or 'u')"""
        for a, b, chord in self.chords:
            notes = shape(chord)
            for beat, length, velocity, way in hits:
                for bar in range(int(np.ceil((b - a) / self.per_bar))):
                    s = a // self.per_bar * self.per_bar + bar * self.per_bar + beat
                    if not a <= s < b:
                        continue
                    order = notes if way == "d" else notes[::-1][:4]
                    for k, p in enumerate(order):
                        lag = k * 0.012 * self.bpm / 60
                        self.add(track, program, s + lag, min(s + length, b), p, velocity)

    def pick(self, program, pattern, track="guitar"):
        """pattern: string choice per eighth: 0 is the bass note, negative counts from the top."""
        for a, b, chord in self.chords:
            notes = shape(chord)
            step = 0.5
            for k in range(int((b - a) / step)):
                p = notes[pattern[k % len(pattern)]]
                self.add(track, program, a + k * step, min(a + k * step + 1.5, b), p, 80)

    def bass(self, pattern):
        for a, b, chord in self.chords:
            r = root(chord)
            for beat, length, up in pattern:
                for bar in range(int(np.ceil((b - a) / self.per_bar))):
                    s = a // self.per_bar * self.per_bar + bar * self.per_bar + beat
                    if a <= s < b:
                        self.add("bass", 33, s, min(s + length, b), r + up, 95)

    def drums(self, pattern):
        for bar in range(len(self.bars)):
            for beat, pitch, velocity in pattern:
                s = bar * self.per_bar + beat
                self.add("drums", 0, s, s + 0.1, pitch, velocity)
            if bar % 8 == 0:
                self.add("drums", 0, bar * self.per_bar, bar * self.per_bar + 1, 49, 100)

    def piano(self, pattern):
        for a, b, chord in self.chords:
            tones = sorted({48 + (p - 48) % 12 + (12 if (p % 12) < 5 else 0) for p in shape(chord)})
            for beat, length in pattern:
                for bar in range(int(np.ceil((b - a) / self.per_bar))):
                    s = a // self.per_bar * self.per_bar + bar * self.per_bar + beat
                    if a <= s < b:
                        for p in [root(chord) + 12, *tones]:
                            self.add("piano", 0, s, min(s + length, b), p, 75)

    def lead(self, program, track="other"):
        for a, b, chord in self.chords:
            tones = [p + 12 for p in shape(chord)[-3:]]
            s = a
            while s < b:
                length = float(self.rng.choice([0.5, 1, 1.5]))
                self.add(track, program, s, min(s + length * 0.95, b), self.rng.choice(tones), 85)
                s += length

    def render(self, out: Path, font: Path):
        import tinysoundfont

        pm = pretty_midi.PrettyMIDI(initial_tempo=self.bpm)
        levels = {"guitar": 1.0, "bass": 0.9, "drums": 0.8, "piano": 0.8, "other": 0.7}
        total = int((self.t(self.end_beat) + 2.5) * RATE)
        mix = np.zeros((total, 2), dtype=np.float32)
        for name, notes in self.tracks.items():
            drum = name == "drums"
            inst = pretty_midi.Instrument(self.programs[name], is_drum=drum, name=name)
            inst.notes = [pretty_midi.Note(v, p, s, e) for s, e, p, v in notes]
            pm.instruments.append(inst)
            synth = tinysoundfont.Synth(samplerate=RATE, gain=-6)
            sid = synth.sfload(str(font))
            synth.program_select(0, sid, 128 if drum else 0, self.programs[name], drum)
            events = [(s, 1, p, v) for s, _, p, v in notes] + [(e, 0, p, 0) for _, e, p, _ in notes]
            track, at = np.zeros((total, 2), dtype=np.float32), 0
            for t, on, p, v in sorted(events):
                i = min(int(t * RATE), total)
                if i > at:
                    track[at:i] = np.frombuffer(synth.generate(i - at), np.float32).reshape(-1, 2)
                    at = i
                synth.noteon(0, p, v) if on else synth.noteoff(0, p)
            if total > at:
                track[at:] = np.frombuffer(synth.generate(total - at), np.float32).reshape(-1, 2)
            track *= levels[name] * 0.12 / (np.sqrt(np.mean(track**2)) + 1e-9)
            mix += track
        mix *= 0.89 / np.abs(mix).max()
        out.mkdir(parents=True, exist_ok=True)
        sf.write(out / f"{self.name}.wav", mix, RATE)
        pm.write(str(out / f"{self.name}.mid"))
        n = self.end_beat
        truth = {
            "beats": self.beats[: n + 1].tolist(),
            "downbeats": self.beats[: n + 1 : self.per_bar].tolist(),
            "chords": [(self.t(a), self.t(b), c) for a, b, c in self.chords],
            "tracks": {
                k: [(s, e, p, v / 127) for s, e, p, v in sorted(v0)]
                for k, v0 in self.tracks.items()
            },
        }
        (out / f"{self.name}.truth.json").write_text(json.dumps(truth))


ROCK = [(b, p, v) for b in range(4) for p, v in ((42, 80),)]
ROCK += [(b + 0.5, 42, 60) for b in range(4)] + [(0, 36, 110), (2, 36, 105), (2.5, 36, 90)]
ROCK += [(1, 38, 110), (3, 38, 110)]
WALTZ = [(0, 36, 100), (1, 42, 70), (2, 42, 70), (1, 38, 60), (2, 38, 60)]


def songs() -> list[Song]:
    out = []
    s = Song("rock", 124, 4, 1)
    s.lay(["Em", "C", "G", "D"] * 3 + ["Am", "C", "G", "D"] + ["Em", "C", "G", "B7"])
    s.strum(29, [(b / 2, 0.5, 90 if b % 2 == 0 else 75, "d") for b in range(8)])
    s.bass([(b / 2, 0.45, 0) for b in range(8)])
    s.drums(ROCK)
    s.lead(80)
    out.append(s)

    s = Song("acoustic", 84, 4, 2, drift=0.03)
    s.lay(["Am", "F", "C", "G", "Am", "F", "C", "E", "Dm", "Am", "F G", "C", "Dm", "Am", "E", "Am"])
    hits = [(0, 1, 95, "d"), (1, 0.5, 80, "d"), (1.5, 0.5, 65, "u"), (2.5, 0.5, 70, "u")]
    s.strum(25, [*hits, (3, 0.5, 85, "d"), (3.5, 0.5, 65, "u")])
    out.append(s)

    s = Song("waltz", 132, 3, 3)
    s.lay(
        ["G", "G", "Em", "Em", "C", "C", "D", "D7"] * 2
        + ["Am", "Am", "Bm", "Bm", "C", "D", "G", "G"]
    )
    s.pick(24, [0, -3, -2, -1, -2, -3])
    s.piano([(0, 2.8)])
    s.bass([(0, 2.5, 0)])
    s.drums(WALTZ)
    out.append(s)

    s = Song("pop", 96, 4, 4)
    s.lay(
        [
            "F#m",
            "D",
            "A",
            "E",
            "F#m",
            "D",
            "A",
            "E",
            "Bm",
            "D",
            "A",
            "C#m",
            "Bm",
            "Dsus4 D",
            "A",
            "A7",
        ]
    )
    s.pick(26, [0, 1, 2, 3, -1, 3, 2, 1][:8] and [0, 1, 2, -1, -2, -1, 2, 1])
    s.piano([(0, 1.9), (2, 1.9)])
    s.bass([(0, 1.4, 0), (1.5, 0.45, 0), (2, 0.9, 0), (3, 0.9, 7)])
    s.drums([(0, 36, 105), (1, 38, 100), (1.5, 36, 90), (2, 36, 95), (3, 38, 100)] + ROCK[:8])
    out.append(s)
    return out


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    font = Path(sys.argv[2]) if len(sys.argv) > 2 else FONT
    for song in songs():
        song.render(folder, font)
        print(song.name, round(song.t(song.end_beat), 1), "s")
