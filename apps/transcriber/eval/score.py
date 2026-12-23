"""Scores drafts of the synthetic songs against their ground truth.

uv run --group eval python eval/score.py <truth dir> <drafts dir>
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import mir_eval
import numpy as np

from transcriber.theory import parse

NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
QUALITY = {"": "maj", "m": "min", "m7": "min7", "sus4": "sus4", "sus2": "sus2", "add9": "maj(9)"}
QUALITY |= {"7": "7", "maj7": "maj7", "dim": "dim", "m7b5": "hdim7", "dim7": "dim7", "aug": "aug"}
QUALITY |= {"7sus4": "sus4(b7)"}


def harte(name: str) -> str:
    c = parse(name)
    return f"{NOTES[c.root]}:{QUALITY[c.quality]}"


def chord_scores(truth: list, chords: list) -> dict:
    """Share of the time with the right chord. `truth`: [(start, end, name)]"""
    end = truth[-1][1]
    ref_i = np.array([[a, b] for a, b, _ in truth])
    ref_l = [harte(c) for *_, c in truth]
    est_i, est_l, last = [], [], truth[0][0]
    for c in chords:
        a, b = max(c["start"], last), min(c["end"], end)
        if b <= a:
            continue
        if a > last:
            est_i.append([last, a])
            est_l.append("N")
        est_i.append([a, b])
        est_l.append(harte(c["chord"]))
        last = b
    if last < end:
        est_i.append([last, end])
        est_l.append("N")
    out = mir_eval.chord.evaluate(ref_i, ref_l, np.array(est_i), est_l)
    return {k: out[k] for k in ("root", "majmin", "sevenths", "mirex")}


def note_f1(ref: list, est: list, tolerance=0.05) -> tuple[float, float, float]:
    if not ref or not est:
        return 0.0, 0.0, 0.0
    hz = mir_eval.util.midi_to_hz
    ri = np.array([[max(0, s), max(e, s + 0.01)] for s, e, *_ in ref])
    ei = np.array([[max(0, n["start"]), max(n["end"], n["start"] + 0.01)] for n in est])
    p, r, f, _ = mir_eval.transcription.precision_recall_f1_overlap(
        ri, hz(np.array([x[2] for x in ref])), ei, hz(np.array([n["pitch"] for n in est])),
        onset_tolerance=tolerance, offset_ratio=None,
    )  # fmt: skip
    return p, r, f


def main(truths: Path, drafts: Path) -> None:
    for path in sorted(truths.glob("*.truth.json")):
        name = path.name.split(".")[0]
        if not (drafts / name / "draft.json").exists():
            continue
        t = json.loads(path.read_text())
        d = json.loads((drafts / name / "draft.json").read_text())
        beats, end = np.array(d["beats"]), t["beats"][-1] + 0.1
        downs = beats[d["downbeats"]]
        start = t["beats"][0] - 0.1
        inside = [x[(x > start) & (x < end)] for x in (beats, downs)]
        fb = mir_eval.beat.f_measure(np.array(t["beats"]), inside[0])
        fd = mir_eval.beat.f_measure(np.array(t["downbeats"]), inside[1])
        c = chord_scores(t["chords"], d["chords"])
        print(
            f"{name:9} {d['timeSignature']} key {d['key']} tempo {d['tempo']}  beat {fb:.2f} "
            f"bar {fd:.2f}  chords root {c['root']:.2f} majmin {c['majmin']:.2f} "
            f"7ths {c['sevenths']:.2f}"
        )
        got = {x["instrument"]: x["notes"] for x in d["tracks"]}
        for k, ref in t["tracks"].items():
            p, r, f = note_f1(ref, got.get(k, []))
            print(f"    {k:7} P {p:.2f} R {r:.2f} F1 {f:.2f}  ({len(ref)} / {len(got.get(k, []))})")
        extra = set(got) - set(t["tracks"])
        if extra:
            print("    invented:", {k: len(got[k]) for k in extra})


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
