import numpy as np
import pytest

from transcriber.grid import (
    Grid,
    build_grid,
    cover,
    quantise,
    smooth,
    track_bars,
    track_beats,
    undo_excursions,
)


def activations(beats, seconds, fps=50, downs=()):
    beat, down = np.full(int(seconds * fps), 0.01), np.full(int(seconds * fps), 0.01)
    for t in beats:
        beat[round(t * fps)] = 0.95
    for t in downs:
        down[round(t * fps)] = 0.95
    return beat, down


def test_track_beats_keeps_one_octave_and_bridges_gaps():
    beats = np.arange(1, 40, 0.6)
    twice = np.arange(1 + 0.6 * 20, 1 + 0.6 * 30, 0.3)  # the network doubles the tempo here
    heard = np.union1d(np.delete(beats, [40, 41, 42]), twice).round(3)
    got = track_beats(*activations(heard, 41, downs=beats[::4]), 50)
    assert len(got) == len(beats)
    assert np.abs(got - beats).max() < 0.03


def test_track_beats_follows_a_changing_tempo():
    beats = np.cumsum(np.concatenate([np.linspace(0.5, 0.62, 30), np.linspace(0.62, 0.52, 30)]))
    got = track_beats(*activations(beats, beats[-1] + 1), 50)
    assert len(got) == len(beats)
    assert np.abs(got - beats).max() < 0.03


def test_smooth_removes_frame_rounding_but_keeps_tempo_changes():
    exact = np.arange(40) * 0.4837
    rounded = np.round(exact * 50) / 50
    assert np.abs(smooth(rounded) - exact).max() < np.abs(rounded - exact).max() / 1.5
    jump = np.concatenate([np.arange(10) * 0.5, 4.5 + np.arange(1, 11) * 0.8])
    assert np.abs(smooth(jump) - jump).max() < 0.03


def test_cover_reaches_both_ends():
    full, before = cover(np.arange(2.1, 9, 0.5), 10.4)
    assert before == 4
    assert 0 <= full[0] < 0.5
    assert full[-1] >= 10.4


@pytest.mark.parametrize("meter", [3, 4])
def test_track_bars_finds_the_meter_and_ignores_a_false_downbeat(meter):
    prob = np.full(48, 0.05)
    prob[1::meter] = 0.95
    prob[meter * 3 + 3] = 0.8
    found, downs = track_bars(prob)
    assert found == meter
    assert downs == list(range(1, 48, meter))


def test_track_bars_accepts_a_real_odd_bar():
    prob = np.full(50, 0.03)
    prob[[*range(0, 24, 4), *range(26, 50, 4)]] = 0.97
    meter, downs = track_bars(prob)
    assert meter == 4
    assert 24 in downs or 26 in downs
    assert downs[-1] == 46


def test_build_grid_covers_the_song_and_numbers_bars():
    beats = np.arange(1.0, 30, 0.5)
    prob = np.full(len(beats), 0.05)
    prob[2::4] = 0.95
    g = build_grid(beats, prob, 31)
    assert g.time_signature == "4/4"
    assert g.tempo == pytest.approx(120, abs=0.5)
    assert 2.0 in np.round(g.beats[g.downbeats], 3)
    assert set(np.diff(g.downbeats)) == {4}


def test_build_grid_without_rhythm_says_so():
    g = build_grid(np.array([1.0, 2.0]), np.array([0.5, 0.5]), 10)
    assert g.warnings
    assert g.beats[-1] >= 10


def test_beats_and_seconds_are_inverse_beyond_the_ends():
    g = Grid(np.array([1.0, 1.5, 2.1, 2.6]), [0])
    for t in (0.2, 1.2, 2.0, 3.4):
        assert float(g.to_time(g.to_beat(t))) == pytest.approx(t)


def test_quantise_snaps_to_sixteenths_and_recognises_triplets():
    g = Grid(np.arange(0, 5, 0.5), [0, 4])
    s, e = quantise(g, np.array([0.01, 0.13, 0.26]), np.array([0.12, 0.25, 0.5]))
    assert s.tolist() == [0, 0.25, 0.5]
    assert e.tolist() == [0.25, 0.5, 1.0]
    third = 0.5 / 3
    s, _ = quantise(g, np.array([0, third, 2 * third]), np.array([third, 2 * third, 0.5]))
    assert s.tolist() == pytest.approx([0, 1 / 3, 2 / 3], abs=1e-3)


def test_a_short_shift_of_the_bars_is_undone():
    bars = [0, 4, 8, 9, 13, 17, 20, 24, 28]
    assert undo_excursions(bars, 4) == [0, 4, 8, 12, 16, 20, 24, 28]
    assert undo_excursions([0, 4, 6, 10, 14], 4) == [0, 4, 6, 10, 14]
