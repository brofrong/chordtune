import numpy as np
import pytest

from transcriber.chords import TRIADS, decode, from_notes, tidy
from transcriber.grid import Grid
from transcriber.theory import ChordName, estimate_key, parse, render, spelling


def grid(bars=8, meter=4, beat=0.5):
    n = bars * meter + 1
    return Grid(np.arange(n) * beat, list(range(0, n, meter)), f"{meter}/4")


@pytest.mark.parametrize("name", ["Am", "F#m7", "Bb", "Csus4", "D/F#", "Bm7b5", "Gmaj7", "E7"])
def test_parse_and_render_round_trip(name):
    key = "F" if "b" in name[:2] else "E"
    assert render(parse(name), spelling(key)) == name


def test_parse_rejects_rubbish():
    with pytest.raises(ValueError):
        parse("H#dim11")


@pytest.mark.parametrize(
    ("key", "pitch", "name"),
    [("F", 10, "Bb"), ("Gm", 3, "Eb"), ("E", 8, "G#"), ("F#m", 1, "C#"), ("C", 10, "Bb")]
    + [("Am", 8, "G#"), ("B", 10, "A#"), ("G", 6, "F#")],
)
def test_spelling_follows_the_key(key, pitch, name):
    assert spelling(key)[pitch] == name


@pytest.mark.parametrize(
    ("chords", "key"),
    [
        ("Am F C G Am F C G Am", "Am"),
        ("G D Em C G D Em C G", "G"),
        ("F#m C#m F#m E F#m C#m F#m E F#m", "F#m"),
        ("Em C G D Em C G D Em", "Em"),
        ("Dm Gm A7 Dm Dm Gm A7 Dm", "Dm"),
    ],
)
def test_key(chords, key):
    names = [parse(c) for c in chords.split()]
    assert estimate_key([(c, 2.0) for c in names], bar_starts=names) == key


def network_output(progression, frames_per_chord=86):
    """What the network gives when it is sure: one-hot heads with a floor."""
    t = len(progression) * frames_per_chord
    sizes = (73, 13, 4, 4, 3, 3)
    out = [np.full((t, s), 0.01) for s in sizes]
    for i, (root, kind, seventh) in enumerate(progression):
        span = slice(i * frames_per_chord, (i + 1) * frames_per_chord)
        out[0][span, (TRIADS[kind] - 1) * 12 + root + 1] = 0.9
        out[1][span, root + 1] = 0.9
        out[2][span, seventh] = 0.9
        for head in out[3:]:
            head[span, 0] = 0.9
    return out


def test_decode_names_chords_on_the_grid():
    probs = network_output([(9, "min", 0), (5, "maj", 0), (0, "maj", 0), (4, "maj", 2)] * 2)
    chords, key = decode(probs, 43.0, grid())
    assert [c.chord for c in chords] == ["Am", "F", "C", "E7"] * 2
    assert [c.startBeat for c in chords] == list(range(0, 32, 4))
    assert key == "Am"
    assert all(c.confidence > 0.8 for c in chords)


def test_decode_ignores_a_one_beat_glitch():
    probs = network_output([(7, "maj", 0)] * 8)
    probs[0][100:115] = 0.012
    probs[0][100:115, 3] = 0.5
    chords, _ = decode(probs, 43.0, grid())
    assert [(c.chord, c.startBeat, c.endBeat) for c in chords] == [("G", 0, 32)]


def test_tidy_folds_a_short_variant_into_its_neighbour():
    am, am7, c = ChordName(9, "m"), ChordName(9, "m7"), ChordName(0)
    assert tidy([(am, 0, 3), (am7, 3, 4), (c, 4, 8)], 4) == [(am, 0, 4), (c, 4, 8)]
    assert tidy([(am, 0, 4), (am7, 4, 8)], 4) == [(am, 0, 4), (am7, 4, 8)]


def test_chords_from_midi_notes():
    shapes = {"Em": (40, 47, 52, 55), "C": (48, 52, 55, 60), "G": (43, 47, 50, 55)}
    shapes |= {"D7": (50, 57, 60, 66)}
    order = ["Em", "C", "G", "D7"] * 2
    notes = [(i * 4, i * 4 + 4, p, 1.0) for i, c in enumerate(order) for p in shapes[c]]
    chords, key = from_notes(notes, grid())
    assert [c.chord for c in chords] == order
    assert key == "Em" or key == "G"
