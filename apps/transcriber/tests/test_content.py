import numpy as np
import pytest

from transcriber import lyrics, notes, sections
from transcriber.grid import Grid
from transcriber.models import Chord, LyricLine


def n(start, end, pitch, velocity=0.8):
    return {"start": start, "end": end, "pitch": pitch, "velocity": velocity}


def test_guitar_keeps_its_range_and_six_strings():
    raw = [n(0, 1, p) for p in (30, 40, 45, 50, 55, 59, 64, 95)] + [n(0.01, 1, 67, 0.3)]
    kept = notes.clean(raw, "guitar")
    assert [x["pitch"] for x in kept] == [40, 45, 50, 55, 59, 64]


def test_new_notes_push_out_the_oldest():
    raw = [n(i * 0.1, 3, 40 + i) for i in range(8)]
    kept = notes.clean(raw, "guitar")
    for t in np.arange(0, 3, 0.05):
        assert sum(x["start"] <= t < x["end"] - 1e-6 for x in kept) <= 6


def test_quiet_octave_struck_with_a_loud_note_is_an_overtone():
    kept = notes.clean([n(0, 1, 45, 0.9), n(0.01, 0.6, 57, 0.2), n(1, 2, 57, 0.8)], "guitar")
    assert [(x["start"], x["pitch"]) for x in kept] == [(0, 45), (1, 57)]


def test_bass_is_one_line():
    kept = notes.clean([n(0, 1, 33), n(0.01, 0.4, 45, 0.3), n(0.8, 1.5, 36)], "bass")
    assert [x["pitch"] for x in kept] == [33, 36]
    assert kept[0]["end"] <= kept[1]["start"]


def test_loudness_becomes_velocity():
    env = np.full(100, -60.0)
    env[0:10], env[50:60] = -10, -30
    got = notes.apply_loudness([n(0, 0.2, 40), n(1, 1.2, 40)], env, 0.02)
    assert got[0]["velocity"] > 0.9
    assert got[1]["velocity"] < 0.6


def test_leakage_in_silence_is_dropped():
    env = np.full(100, -20.0)
    env[50:] = -80
    assert len(notes.drop_silent([n(0, 0.2, 40), n(1.4, 1.6, 40)], env, 0.02)) == 1


def test_to_notes_merges_doubles_on_one_step():
    g = Grid(np.arange(0, 5, 0.5), [0])
    got = notes.to_notes([n(0, 0.3, 40), n(0.05, 0.3, 40), n(0.5, 1, 40)], g)
    assert [(x.startBeat, x.pitch) for x in got] == [(0, 40), (1, 40)]


HOP = 0.02


def seg(start, end, text, **extra):
    words = text.split()
    step = (end - start) / len(words)
    return {
        "start": start,
        "end": end,
        "text": text,
        "no_speech": 0.1,
        "logprob": -0.3,
        "compression": 1.2,
        "words": [
            {"start": start + i * step, "end": start + (i + 1) * step, "text": f" {w}"}
            for i, w in enumerate(words)
        ],
        **extra,
    }


def test_passages_bridge_breaths_and_split_long_stretches():
    voiced = np.zeros(int(80 / HOP), dtype=bool)
    for a, b in ((5, 15), (15.5, 30), (32, 50), (70, 75)):
        voiced[int(a / HOP) : int(b / HOP)] = True
    got = lyrics.passages(voiced, HOP)
    assert all(b - a <= 28.6 for a, b in got)
    assert [round(a) for a, _ in got] == [5, 32, 70]


def test_invented_credits_and_silent_segments_go():
    voiced = np.ones(2000, dtype=bool)
    voiced[1000:] = False
    raw = [
        seg(1, 4, "вот и песня начинается"),
        seg(5, 8, "Субтитры сделал DimaTorzok"),
        seg(9, 10, "♪♪"),
        seg(25, 30, "этого никто не пел"),
    ]
    assert [s["text"] for s in lyrics.clean(raw, voiced, HOP)] == ["вот и песня начинается"]


def test_loops_are_cut():
    text = " ".join(["ла"] * 40)
    got = lyrics.clean([seg(0, 10, text, compression=9.0)], np.ones(1000, dtype=bool), HOP)
    assert len(got[0]["words"]) == 4


def test_lines_break_at_pauses_and_stay_ordered():
    s = seg(0, 4, "раз два три четыре")
    for w in s["words"][2:]:
        w["start"] += 2
        w["end"] += 2
    got = lyrics.lines([s])
    assert [x.text for x in got] == ["раз два", "три четыре"]
    assert all(w.start <= w.end for x in got for w in x.words)


def test_long_lines_are_split():
    text = "one two three four five six, seven eight nine ten eleven twelve"
    got = lyrics.lines([seg(0, 6, text)])
    assert next(x.text for x in got).endswith("six,")
    assert all(len(x.words) <= 9 for x in got)


def song_with_chorus():
    g = Grid(np.arange(0, 129) * 0.5, list(range(0, 129, 4)))
    names = ["Am"] * 4 + ["Am", "F", "C", "G"] * 2 + ["Dm", "F", "G", "Am"] * 2
    names += ["Am", "F", "C", "G"] * 2 + ["Dm", "F", "G", "Am"] * 1
    chords = [
        Chord(start=i * 2, end=i * 2 + 2, startBeat=i * 4, endBeat=i * 4 + 4, chord=c, confidence=1)
        for i, c in enumerate(names)
    ]
    loud = np.full(3200, -30.0)
    for a, b in ((24, 40), (56, 64)):
        loud[int(a / HOP) : int(b / HOP)] = -12

    def line(t, text):
        return LyricLine(start=t, end=t + 3, text=text)

    chorus = ["гори гори моя звезда над полем", "звезда любви приветная моя"]
    text = [line(8, "первый куплет начинается здесь"), line(13, "и продолжается вот так")]
    text += [line(18, "а потом ещё одна строка")]
    text += [line(24, chorus[0]), line(28, chorus[1]), line(33, chorus[0])]
    text += [line(40, "второй куплет совсем другой"), line(45, "другие в нём слова поют")]
    text += [line(50, "и снова строчка про своё"), line(56, chorus[0]), line(60, chorus[1])]
    return g, chords, text, {"guitar": loud}


def test_sections_find_the_repeated_chorus():
    got = sections.build(*song_with_chorus(), HOP)
    assert [s.label for s in got] == ["Вступление", "Куплет 1", "Припев", "Куплет 2", "Припев"]
    assert [s.startBeat for s in got] == [0, 16, 48, 80, 112]


def test_instrumental_gets_neutral_parts():
    g, chords, _, loud = song_with_chorus()
    got = sections.build(g, chords, [], loud, HOP)
    assert got
    assert all(s.label.startswith("Часть") and s.kind is None for s in got)
    assert got[-1].endBeat == pytest.approx(128)
