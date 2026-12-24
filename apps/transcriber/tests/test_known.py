import os

import numpy as np
import pytest

from transcriber import batch, chords, known, midi, notes, sections, tone
from transcriber.grid import Grid
from transcriber.models import Chord, LyricLine, Word
from transcriber.theory import estimate_key, parse

HOP = 0.02
SYNCED = "[00:10.00] Первая строка песни\n[00:14.00] Вторая строка песни\n[00:18.00]\n"
SYNCED += "[00:20.00] Это припев поём\n[00:24.00] Снова припев поём"
PLAIN = "Первая строка песни\nВторая строка песни\n\nЭто припев поём\nСнова припев поём"


def entry(**extra):
    return {
        "id": 1,
        "trackName": "Песня",
        "artistName": "Группа",
        "duration": 30,
        "syncedLyrics": SYNCED,
        "plainLyrics": PLAIN,
        **extra,
    }


def sung(lines, starts, step=0.5):
    """Words as Whisper reports them, and where the voice sounds."""
    words, voiced = [], np.zeros(int(40 / HOP), dtype=bool)
    for line, t in zip(lines, starts, strict=True):
        for k, w in enumerate(line.split()):
            words.append({"start": t + k * step, "end": t + k * step + 0.4, "text": f" {w}"})
        voiced[int(t / HOP) : int((t + step * len(line.split())) / HOP)] = True
    return words, voiced


def spread(a, b, text):
    """A stand-in aligner: the words evenly over the passage."""
    words = text.split()
    size = (b - a) / len(words)
    return [
        {"start": a + k * size, "end": a + (k + 1) * size, "text": f" {w}", "p": 1.0}
        for k, w in enumerate(words)
    ]


def test_read_takes_times_and_stanzas():
    text = known.read(SYNCED, PLAIN)
    assert text.times == [10, 14, 20, 24]
    assert text.blocks == [0, 0, 1, 1]
    assert known.read(None, "[Припев:]\nРаз два (x2)\n").lines == ["Раз два"]
    assert known.read(None, None) is None


def test_choose_prefers_the_same_recording_and_drops_other_songs():
    found = [
        entry(id=1, duration=200),
        entry(id=2, duration=31),
        entry(id=3, trackName="Совсем другая"),
        entry(id=4, artistName="Кто-то ещё там"),
        entry(id=5, trackName="Песня (Live)", duration=60),
        entry(id=6, duration=30, syncedLyrics=None),
    ]
    assert [t.ident for t in known.choose(found, "Группа", "Песня", 30)] == [2, 6, 5]


def test_a_band_under_another_spelling_needs_the_same_length():
    found = [
        entry(id=1, artistName="Gruppa", duration=31),
        entry(id=2, artistName="X", duration=90),
    ]
    assert known.choose(found, "Группа", "Песня", 30) == []
    assert [t.ident for t in known.choose(found, None, "Песня", 30)] == [1]


def test_match_keeps_order_and_forgives_misheard_words():
    pairs = known.match(["группа", "крови", "на", "рукаве"], ["ну", "круппа", "крови", "рукаве"])
    assert pairs == [(0, 1), (1, 2), (3, 3)]


def test_fit_puts_published_words_at_the_sung_times():
    text = known.read(SYNCED, PLAIN)
    text.duration = 30
    heard = ["Первая срока песни", "Вторая строка песен", "Это припев поем", "Снова припев"]
    starts = [11.5, 15.5, 21.5, 25.5]
    words, voiced = sung(heard, starts)
    fitted = known.fit(text, words, voiced, HOP, 30, [(11.3, 17.5), (21.3, 27)], spread)
    assert [x.text for x in fitted.lines] == text.lines
    assert [x.start for x in fitted.lines] == pytest.approx(starts, abs=0.05)
    assert fitted.blocks == [0, 0, 1, 1]
    for line in fitted.lines:
        times = [w.start for w in line.words]
        assert times == sorted(times)


def test_a_wrong_stamp_does_not_overrule_what_was_heard():
    text = known.read(SYNCED.replace("00:20", "00:16"), PLAIN)
    text.duration = 30
    starts = [11.5, 15.5, 21.5, 25.5]
    words, voiced = sung(text.lines, starts)
    fitted = known.fit(text, words, voiced, HOP, 30, [(11.3, 17.5), (21.3, 27)], spread)
    assert [x.start for x in fitted.lines] == pytest.approx(starts, abs=0.05)


def test_fit_refuses_another_text():
    text = known.read(None, "Nothing here is alike\nNot a single word of it")
    words, voiced = sung(["Первая строка песни", "Вторая строка песни"], [11, 15])
    assert known.fit(text, words, voiced, HOP, 30, [(10, 18)], spread) is None


def test_unreachable_service_is_not_an_error(monkeypatch):
    def refuse(*_, **__):
        raise OSError("no network")

    monkeypatch.setattr(known.urllib.request, "urlopen", refuse)
    assert known.search("Группа", "Песня", 30) == []


def lines(*texts):
    return [
        LyricLine(
            start=4.0 * i,
            end=4.0 * i + 3,
            text=t,
            words=[Word(start=4.0 * i, end=4.0 * i + 3, text=t)],
        )
        for i, t in enumerate(texts)
    ]


CHORUS = ("Мы поём одну и ту же песню", "И она нам не надоедает")


def test_stanza_that_comes_back_is_the_chorus():
    rows = lines(
        "Утро красит нежным светом",
        "Стены древнего кремля",
        *CHORUS,
        "Вечер был",
        "И прошёл",
        *CHORUS,
    )
    found = sections.stanzas(rows, [0, 0, 1, 1, 2, 2, 3, 3])
    assert [x[2] for x in found] == [False, True, False, True]


def test_chorus_printed_together_with_its_verse_is_cut_out():
    rows = lines(
        "Утро красит нежным светом", "Стены древнего кремля", *CHORUS,
        "Кипучая и могучая страна", "Никем непобедимая земля", *CHORUS,
    )  # fmt: skip
    found = sections.stanzas(rows, [0, 0, 0, 0, 1, 1, 1, 1])
    assert found == [(0, 1, False), (2, 3, True), (4, 5, False), (6, 7, True)]


def test_refrain_inside_a_text_printed_without_breaks():
    verse = [
        "Утро красит нежным светом",
        "Стены древнего кремля",
        "Просыпается с рассветом",
        "Вся советская земля",
        "Холодок бежит за ворот",
        "Шум на улицах сильней",
    ]
    other = [
        "Выхожу один я на дорогу",
        "Сквозь туман кремнистый путь блестит",
        "Ночь тиха, пустыня внемлет богу",
        "И звезда с звездою говорит",
        "В небесах торжественно и чудно",
        "Спит земля в сиянье голубом",
    ]
    rows = lines(*verse, *CHORUS, *other, *CHORUS, "И всё закончилось внезапно")
    found = sections.stanzas(rows, [0] * len(rows))
    assert [(a, b) for a, b, chorus in found if chorus] == [(6, 7), (14, 15)]


def test_key_rests_where_the_loop_starts():
    loop = [parse(x) for x in ("Em", "C", "G", "D/F#")]
    assert estimate_key([(c, 2.0) for c in loop * 8], None, loop * 8) == "Em"
    loop = [parse(x) for x in ("G", "D", "Em", "C")]
    assert estimate_key([(c, 2.0) for c in loop * 8], None, loop * 8) == "G"


def test_bass_decides_between_a_chord_and_its_inversion():
    grid = Grid(np.arange(5) * 0.5, [0, 4])
    vocabulary = chords.states()
    names = [
        None if s.chord is None else (s.chord.root, s.chord.bass, s.chord.family)
        for s in vocabulary
    ]
    low = [{"start": 0.0, "end": 2.0, "pitch": 30, "velocity": 1}]
    got = chords.bass_evidence(low, grid, vocabulary)[0]
    assert got[names.index((2, 6, "maj"))] > got[names.index((2, None, "maj"))]
    assert got[names.index((2, None, "maj"))] > got[names.index((7, None, "maj"))]


def test_weak_bars_are_found_and_filled_with_chord_tones():
    grid = Grid(np.arange(13) * 0.5, [0, 4, 8, 12])
    env = np.full(int(6 / HOP), -10.0)
    raw = [{"start": 0.0, "end": 2.0, "pitch": 52, "velocity": 1}]
    weak = notes.weak_bars(raw, env, HOP, grid)
    assert weak == [(4, 12)]
    chord = Chord(start=0, end=6, startBeat=0, endBeat=12, chord="Em", confidence=1)
    rough = [
        {"start": t, "end": t + 1, "pitch": p, "velocity": 1}
        for t, p in ((1, 40), (3, 40), (4, 41))
    ]
    assert [(n["start"], n["pitch"]) for n in notes.fill_weak(raw, rough, weak, [chord], grid)] == [
        (0.0, 52),
        (3, 40),
    ]


def test_guitar_tone():
    rate = tone.RATE
    t = np.arange(rate * 8) / rate
    rng = np.random.default_rng(1)
    pluck = np.exp(-4 * (t % 0.5)) * sum(
        np.sin(2 * np.pi * 110 * k * t) / k**2 for k in range(1, 6)
    )
    assert tone.guitar_program((0.3 * pluck).astype(np.float32), band=False) == tone.STEEL
    assert tone.guitar_program((0.3 * pluck).astype(np.float32), band=True) == tone.CLEAN
    wall = np.tanh(8 * np.sin(2 * np.pi * 110 * t)) + 0.4 * rng.standard_normal(len(t))
    assert tone.guitar_program((0.3 * wall).astype(np.float32), band=True) >= tone.OVERDRIVEN


def test_karaoke_syllables_become_lines():
    timed = [
        (0, "Hel-"),
        (0.5, "lo "),
        (1, "big "),
        (1.5, "world\r"),
        (2, "/No"),
        (2.3, "w"),
        (9, "end"),
    ]
    assert [[w["text"] for w in x] for x in midi.lyric_lines(timed)] == [
        ["Hello", "big", "world"],
        ["Now"],
        ["end"],
    ]


def test_batch_goes_on_after_a_failure_and_skips_what_is_done(tmp_path, monkeypatch, capsys):
    songs = [{"slug": "a", "rank": i, "title": "t", "artist": "x"} for i in range(4)]
    (tmp_path / "songs.json").write_text(batch.json.dumps(songs))
    audio, out = tmp_path / "audio", tmp_path / "out"
    audio.mkdir()
    for i in (0, 1, 2):
        (audio / f"a-{i}.m4a").write_bytes(b"x")
    (out / "a-0").mkdir(parents=True)
    (out / "a-0" / "draft.json").write_text("{}")
    ran = []

    def run(i, *_):
        ran.append(i)
        return "failed" if i == 1 else "ok"

    monkeypatch.setattr(batch, "_run", run)
    monkeypatch.setattr(batch, "SETTLED", 0)
    monkeypatch.setattr("sys.argv", ["batch", str(tmp_path / "songs.json"), str(audio), str(out)])
    with pytest.raises(SystemExit) as stop:
        batch.main()
    assert stop.value.code == 1
    assert ran == [1, 2]
    assert "No audio yet: ['a-3']" in capsys.readouterr().out


def test_batch_leaves_files_that_are_still_written(tmp_path):
    song = {"slug": "a", "rank": 1}
    file = tmp_path / "a-1.m4a"
    file.write_bytes(b"x")
    (tmp_path / "a-12.temp.m4a").write_bytes(b"x")
    assert batch._audio(song, tmp_path) is None
    batch_age = file.stat().st_mtime - 60
    os.utime(file, (batch_age, batch_age))
    assert batch._audio(song, tmp_path) == file
    (tmp_path / "a-1.temp.m4a").write_bytes(b"x")
    assert batch._audio(song, tmp_path) is None
