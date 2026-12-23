import json

import mido
import pytest

from transcriber import midi, pipeline


def make(path, meter=(4, 4), tempo=500000):
    m = mido.MidiFile(ticks_per_beat=480)
    head = mido.MidiTrack()
    head.append(mido.MetaMessage("track_name", name="My song"))
    head.append(mido.MetaMessage("set_tempo", tempo=tempo))
    head.append(mido.MetaMessage("time_signature", numerator=meter[0], denominator=meter[1]))
    gtr = mido.MidiTrack()
    gtr.append(mido.Message("program_change", program=27, channel=0))
    shapes = [(40, 47, 52, 55, 59), (48, 52, 55, 60), (43, 47, 50, 55), (50, 57, 62, 66)] * 2
    bar = 480 * 4 * meter[0] // meter[1]
    for s in shapes:
        for p in s:
            gtr.append(mido.Message("note_on", note=p, velocity=90, channel=0))
        for i, p in enumerate(s):
            gtr.append(mido.Message("note_off", note=p, channel=0, time=0 if i else bar))
    drums = mido.MidiTrack()
    for _ in range(8):
        drums.append(mido.Message("note_on", note=36, velocity=100, channel=9))
        drums.append(mido.Message("note_off", note=36, channel=9, time=bar))
    m.tracks += [head, gtr, drums]
    m.save(path)
    return path


def test_midi_maps_tracks_and_finds_harmony(tmp_path):
    draft = pipeline.transcribe(make(tmp_path / "a.mid"), tmp_path / "out")
    assert [(t.id, t.instrument, t.program) for t in draft.tracks] == [
        ("guitar", "guitar", 27),
        ("drums", "drums", 0),
    ]
    assert [c.chord for c in draft.chords] == ["Em", "C", "G", "D"] * 2
    assert draft.tempo == 120
    assert draft.downbeats[:3] == [0, 4, 8]
    assert draft.title == "My song"
    assert draft.stems == {}
    saved = json.loads((tmp_path / "out" / "draft.json").read_text())
    assert saved["version"] == 1


@pytest.mark.parametrize(("meter", "name", "per_bar"), [((3, 4), "3/4", 3), ((6, 8), "6/8", 6)])
def test_meters(tmp_path, meter, name, per_bar):
    draft = pipeline.transcribe(make(tmp_path / "a.mid", meter), tmp_path / "out")
    assert draft.timeSignature == name
    assert draft.downbeats[1] - draft.downbeats[0] == per_bar


def test_preview_keeps_notes_and_time(tmp_path):
    source = make(tmp_path / "a.mid", tempo=600000)
    draft = pipeline.transcribe(source, tmp_path / "out")
    again = midi.read(tmp_path / "out" / "preview.mid")
    first = [n["start"] for n in again["tracks"][0]["notes"]]
    assert first == pytest.approx([n.start for n in draft.tracks[0].notes], abs=0.01)


def test_broken_files_are_refused(tmp_path):
    bad = tmp_path / "bad.mid"
    bad.write_bytes(b"MThd\0\0\0\6\0\1")
    with pytest.raises(midi.MidiError):
        midi.read(bad)
    empty = tmp_path / "empty.mid"
    m = mido.MidiFile()
    m.tracks.append(mido.MidiTrack())
    m.save(empty)
    with pytest.raises(midi.MidiError):
        midi.read(empty)


def test_schema_file_is_current():
    from pathlib import Path

    from transcriber.models import ScoreDraft

    saved = json.loads((Path(__file__).parents[1] / "schema.json").read_text())
    assert saved == ScoreDraft.model_json_schema()
