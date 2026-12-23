"""MIDI in (tracks map straight to the draft) and out (preview file)."""

from __future__ import annotations

import re
from pathlib import Path

import mido
import numpy as np

from .grid import Grid
from .models import ScoreDraft

NAMES = {
    "guitar": "Гитара",
    "bass": "Бас",
    "drums": "Ударные",
    "piano": "Клавиши",
    "vocals": "Вокал",
    "other": "Другое",
}
PROGRAMS = {"guitar": 25, "bass": 33, "drums": 0, "piano": 0, "vocals": 53, "other": 48}


class MidiError(ValueError):
    """Not a usable MIDI file. The message is safe to show to the user."""


def instrument_for(program: int, drums: bool, name: str = "") -> str:
    low = name.lower()
    if drums:
        return "drums"
    if any(w in low for w in ("vocal", "voice", "вокал", "голос", "melody", "lyric")):
        return "vocals"
    if program < 8 or 16 <= program < 24:
        return "piano"
    if 24 <= program < 32:
        return "guitar"
    if 32 <= program < 40:
        return "bass"
    return "vocals" if 52 <= program <= 54 else "other"


def read(path: Path) -> dict:
    """{grid, tracks: [{name, instrument, program, notes}], duration, lyrics, title}.

    Notes carry seconds and exact beats, so MIDI input needs no quantisation guesswork.
    """
    try:
        mid = mido.MidiFile(path, clip=True)
        if mid.ticks_per_beat <= 0 or mid.type == 2:
            raise ValueError("unsupported timing")
    except Exception as e:
        raise MidiError("Не удалось прочитать MIDI-файл") from e

    tempo_map, meters = [(0, 500000)], [(0, 4, 4)]
    channels: dict[tuple[int, int], dict] = {}
    words: list[tuple[int, str]] = []
    title = None
    last = 0
    for index, track in enumerate(mid.tracks):
        tick, name = 0, ""
        programs = dict.fromkeys(range(16), 0)
        open_notes: dict[tuple[int, int], list[tuple[int, int]]] = {}
        for msg in track:
            tick += msg.time
            if msg.type == "track_name":
                name = _text(msg.name)
                if index == 0 and mid.type == 1 and name:
                    title = name
            elif msg.type == "set_tempo":
                tempo_map.append((tick, msg.tempo))
            elif msg.type == "time_signature":
                meters.append((tick, msg.numerator, msg.denominator))
            elif msg.type == "lyrics":
                words.append((tick, _text(msg.text)))
            elif msg.type == "program_change":
                programs[msg.channel] = msg.program
            elif msg.type == "note_on" and msg.velocity > 0:
                open_notes.setdefault((msg.channel, msg.note), []).append((tick, msg.velocity))
                key = (index, msg.channel)
                channels.setdefault(
                    key, {"name": name, "program": programs[msg.channel], "notes": []}
                )
            elif msg.type in ("note_off", "note_on"):
                stack = open_notes.get((msg.channel, msg.note))
                if stack:
                    start, velocity = stack.pop(0)
                    channels[(index, msg.channel)]["notes"].append(
                        (start, max(tick, start + 1), msg.note, velocity)
                    )
                    last = max(last, tick)
    if not any(c["notes"] for c in channels.values()):
        raise MidiError("В MIDI-файле нет нот")

    tempo_map = sorted(dict(tempo_map).items())
    ticks = np.array([t for t, _ in tempo_map], dtype=float)
    per_tick = np.array([v for _, v in tempo_map]) / 1e6 / mid.ticks_per_beat
    at = np.concatenate([[0], np.cumsum(np.diff(ticks) * per_tick[:-1])])

    def seconds(tick) -> np.ndarray:
        tick = np.asarray(tick, dtype=float)
        i = np.clip(np.searchsorted(ticks, tick, side="right") - 1, 0, len(ticks) - 1)
        return at[i] + (tick - ticks[i]) * per_tick[i]

    # Bars by the file's own meters; the contract knows three, the commonest of them wins.
    meters = sorted({t: (n, d) for t, n, d in meters}.items())
    spans: dict[tuple[int, int], int] = {}
    for (t, m), nxt in zip(meters, [*[t for t, _ in meters[1:]], last]):
        spans[m] = spans.get(m, 0) + max(nxt - t, 0)
    n, d = max(spans, key=spans.get) if spans else (4, 4)
    eighths = d == 8 and n % 3 == 0
    signature = "6/8" if eighths else "3/4" if n == 3 else "4/4"
    unit = mid.ticks_per_beat / 2 if eighths else mid.ticks_per_beat
    count = int(np.ceil(last / unit)) + 1
    beats = seconds(np.arange(count + 1) * unit)
    downs: set[int] = set()
    for (t, (num, den)), nxt in zip(meters, [*[t for t, _ in meters[1:]], count * unit]):
        bar = num * mid.ticks_per_beat * 4 / den
        for tick in np.arange(t, nxt, bar):
            downs.add(round(tick / unit))
    warnings = []
    if (n, d) not in ((4, 4), (3, 4), (6, 8), (2, 4), (2, 2), (12, 8)):
        warnings.append(f"Размер {n}/{d} записан как {signature}")
    grid = Grid(beats, sorted(x for x in downs if x <= count), signature, warnings)

    tracks = []
    for (_, channel), c in sorted(channels.items()):
        notes = [
            {
                "start": float(seconds(a)),
                "end": float(seconds(b)),
                "startBeat": a / unit,
                "endBeat": b / unit,
                "pitch": p,
                "velocity": v / 127,
            }
            for a, b, p, v in sorted(c["notes"])
        ]
        kind = instrument_for(c["program"], channel == 9, c["name"])
        tracks.append(
            {
                "name": c["name"] or NAMES[kind],
                "instrument": kind,
                "program": 0 if kind == "drums" else c["program"],
                "notes": notes,
            }
        )
    timed = [(float(seconds(t)), w) for t, w in sorted(words)]
    return {
        "grid": grid,
        "tracks": tracks,
        "duration": float(seconds(last)),
        "lyrics": timed,
        "title": title,
    }


def lyric_lines(timed: list[tuple[float, str]]) -> list[list[dict]]:
    """Karaoke syllables [(seconds, text)] to lines of words.

    A space, before or after, ends a word; a line ends at a break mark (newline, / or \\) or after
    a pause.
    """
    out: list[list[dict]] = [[]]
    fresh, before = True, None
    for at, raw in timed:
        if before is not None and at - before > 3:
            out.append([])
            fresh = True
        before = at
        for k, piece in enumerate(re.split(r"[\r\n/\\]+", raw)):
            if k:
                out.append([])
                fresh = True
            if not piece.strip():
                fresh = fresh or bool(piece)
                continue
            if fresh or piece[0].isspace() or not out[-1]:
                if out[-1]:
                    out[-1][-1]["end"] = min(at, out[-1][-1]["end"] + 1)
                out[-1].append({"start": at, "end": at + 0.4, "text": ""})
            word = out[-1][-1]
            joined = piece.strip()
            word["text"] += joined[:-1] if joined.endswith("-") and len(joined) > 1 else joined
            word["end"] = at + 0.4
            fresh = piece[-1].isspace()
    return [line for line in out if line]


def _text(raw: str) -> str:
    """mido decodes text as latin-1; most real files are UTF-8 or CP1251."""
    data = raw.encode("latin-1", errors="replace")
    for encoding in ("utf-8", "cp1251"):
        try:
            return data.decode(encoding).strip("\x00")
        except UnicodeDecodeError:
            continue
    return raw


def write(draft: ScoreDraft, path: Path, quantised: bool = True) -> None:
    """A type 1 file with a tempo map that follows the beats."""
    division = 480
    mid = mido.MidiFile(type=1, ticks_per_beat=division)
    eighths = draft.timeSignature == "6/8"
    unit = division // 2 if eighths else division
    meta = mido.MidiTrack()
    mid.tracks.append(meta)
    top, bottom = (int(x) for x in draft.timeSignature.split("/"))
    grid = Grid(np.array(draft.beats), draft.downbeats, draft.timeSignature)
    events: list[tuple[int, int, object]] = []
    # MIDI bars count from tick 0: shift so that the first downbeat starts a bar.
    first = draft.downbeats[0] if draft.downbeats else 0
    shift = (-first) % top
    events.append((0, 0, mido.MetaMessage("time_signature", numerator=top, denominator=bottom)))
    if shift and len(draft.beats) > 1:
        events.append((0, 1, _tempo(draft.beats[1] - draft.beats[0], unit, division)))
    previous = None
    for i, (a, b) in enumerate(zip(draft.beats, draft.beats[1:])):
        value = _tempo(b - a, unit, division)
        if previous is None or value.tempo != previous:
            events.append(((i + shift) * unit, 1, value))
            previous = value.tempo
    for section in draft.sections:
        tick = round((section.startBeat + shift) * unit)
        text = section.label.encode("utf-8").decode("latin-1")
        events.append((tick, 2, mido.MetaMessage("marker", text=text)))
    _write_track(meta, events)
    free = [c for c in range(16) if c != 9]
    for k, track in enumerate(draft.tracks):
        out = mido.MidiTrack()
        mid.tracks.append(out)
        channel = 9 if track.instrument == "drums" else free[k % len(free)]
        name = track.name.encode("utf-8").decode("latin-1")
        items: list[tuple[int, int, object]] = [
            (0, 0, mido.MetaMessage("track_name", name=name)),
            (0, 1, mido.Message("program_change", channel=channel, program=track.program)),
        ]
        for n in track.notes:
            if quantised:
                a, b = n.startBeat, n.endBeat
            else:
                a, b = float(grid.to_beat(n.start)), float(grid.to_beat(n.end))
            on = max(0, round((a + shift) * unit))
            off = max(on + 1, round((b + shift) * unit))
            velocity = max(1, round(n.velocity * 127))
            args = {"channel": channel, "note": n.pitch}
            items.append((on, 3, mido.Message("note_on", velocity=velocity, **args)))
            items.append((off, 2, mido.Message("note_off", velocity=0, **args)))
        _write_track(out, items)
    mid.save(path)


def _tempo(seconds: float, unit: int, division: int) -> mido.MetaMessage:
    micro = int(np.clip(seconds * 1e6 * division / unit, 1, 16777215))
    return mido.MetaMessage("set_tempo", tempo=micro)


def _write_track(track: mido.MidiTrack, events: list[tuple[int, int, object]]) -> None:
    now = 0
    for tick, _, msg in sorted(events, key=lambda e: (e[0], e[1])):
        track.append(msg.copy(time=tick - now))
        now = tick
    track.append(mido.MetaMessage("end_of_track", time=0))
