"""One song in, a ScoreDraft and its files out."""

from __future__ import annotations

import logging
import tempfile
import time
from collections.abc import Callable
from pathlib import Path

import numpy as np

from . import audio, chords, lyrics, midi, notes, sections
from .config import MAX_SECONDS
from .grid import build_grid
from .models import ScoreDraft, Track

log = logging.getLogger("transcriber")
Progress = Callable[[str, float], None]
HOP = 0.02
# Share of the total time each stage takes, for the progress bar.
STAGES = {
    "decode": 0.02,
    "beats": 0.04,
    "separate": 0.60,
    "chords": 0.05,
    "notes": 0.14,
    "lyrics": 0.12,
    "finish": 0.03,
}
SILENT_DB = -48.0


class _Meter:
    def __init__(self, report: Progress):
        self.report, self.done, self.stage, self.began = report, 0.0, None, time.monotonic()

    def start(self, stage: str) -> None:
        self._end()
        self.stage, self.began = stage, time.monotonic()
        self.report(stage, self.done)

    def part(self, share: float) -> None:
        self.report(self.stage, self.done + STAGES[self.stage] * share)

    def _end(self) -> None:
        if self.stage:
            log.info("%s took %.1f s", self.stage, time.monotonic() - self.began)
            self.done += STAGES[self.stage]

    def finish(self) -> None:
        self._end()
        self.stage = None


def is_midi(path: Path) -> bool:
    with path.open("rb") as f:
        return f.read(4) == b"MThd"


def transcribe(
    source: Path,
    out: Path,
    title: str | None = None,
    artist: str | None = None,
    language: str | None = None,
    progress: Progress = lambda stage, share: None,
) -> ScoreDraft:
    """Writes draft.json, preview.mid and, for audio, source.m4a and stems/*.m4a into `out`."""
    out.mkdir(parents=True, exist_ok=True)
    if is_midi(source):
        draft = from_midi(source, title, artist)
    else:
        draft = from_audio(source, out, title, artist, language, progress)
    (out / "draft.json").write_text(draft.model_dump_json(indent=1))
    midi.write(draft, out / "preview.mid")
    return draft


def from_midi(source: Path, title: str | None, artist: str | None) -> ScoreDraft:
    data = midi.read(source)
    grid = data["grid"]
    tracks, counts = [], {}
    for t in data["tracks"]:
        kind = t["instrument"]
        counts[kind] = counts.get(kind, 0) + 1
        ident = kind if counts[kind] == 1 else f"{kind}-{counts[kind]}"
        items = [
            {**n, "startBeat": round(n["startBeat"], 4), "endBeat": round(n["endBeat"], 4)}
            for n in t["notes"]
        ]
        tracks.append(Track(id=ident, **{**t, "notes": items}))
    # Sung and lead lines colour the harmony less than the accompaniment does.
    weigh = {"drums": 0.0, "vocals": 0.3, "bass": 1.5}
    pitched = [
        (n.startBeat, n.endBeat, n.pitch, weigh.get(t.instrument, 1.0) * (0.3 + n.velocity))
        for t in tracks
        for n in t.notes
        if weigh.get(t.instrument, 1.0)
    ]
    found, key = chords.from_notes(pitched, grid)
    return ScoreDraft(
        title=title or data["title"],
        artist=artist,
        duration=round(data["duration"], 3),
        tempo=round(grid.tempo, 2),
        timeSignature=grid.time_signature,
        key=key,
        beats=[round(float(b), 4) for b in grid.beats],
        downbeats=grid.downbeats,
        chords=found,
        sections=sections.build(grid, found, [], {}, HOP),
        tracks=tracks,
        warnings=grid.warnings,
    )


def from_audio(
    source: Path,
    out: Path,
    title: str | None,
    artist: str | None,
    language: str | None,
    progress: Progress,
) -> ScoreDraft:
    from .engines import beats as beat_engine
    from .engines import chordnet, separation

    meter = _Meter(progress)
    warnings: list[str] = []
    meter.start("decode")
    info = audio.probe(source)
    with tempfile.TemporaryDirectory(prefix="transcriber-") as tmp:
        mix = audio.decode(source, Path(tmp) / "mix.wav", MAX_SECONDS)
    duration = len(mix) / audio.RATE
    if info["duration"] > MAX_SECONDS + 1:
        warnings.append(f"Разобраны только первые {MAX_SECONDS // 60} мин записи")
    if audio.rms_db(mix) < -70:
        raise audio.AudioError("В записи тишина")
    audio.encode_m4a(mix, out / "source.m4a", 160)
    mix22 = audio.mono(mix, 22050)

    meter.start("beats")
    beat, down = beat_engine.activations(mix22)

    meter.start("separate")
    stems = separation.separate(mix, meter.part)
    names = _write_stems(stems, out / "stems")
    envelopes = {k: audio.envelope_db(audio.mono(v, 16000), 16000, HOP) for k, v in stems.items()}
    present = {k for k, v in stems.items() if _present(envelopes[k], audio.rms_db(mix))}

    times, probs = beat_engine.pick(beat, down)
    grid = build_grid(times, probs, duration)
    warnings += grid.warnings

    meter.start("chords")
    harmony = sum(stems[k] for k in ("guitar", "bass", "piano", "other"))
    views = [chordnet.probabilities(mix22)]
    if audio.rms_db(harmony) > -50:
        views.append(chordnet.probabilities(audio.mono(harmony, 22050)))
    joint = [sum(v) / len(views) for v in zip(*views)]
    found, key = chords.decode(joint, chordnet.FPS, grid)

    meter.start("notes")
    tracks = _tracks(stems, envelopes, present, grid, meter)

    meter.start("lyrics")
    lines, lang = [], None
    if "vocals" in present:
        lines, lang = _lyrics(stems["vocals"], envelopes["vocals"], language)
        if not lines:
            lang = None
    if "vocals" in present and not lines:
        warnings.append("Голос слышен, но слова разобрать не удалось")

    meter.start("finish")
    parts = sections.build(grid, found, lines, envelopes, HOP)
    if not found:
        warnings.append("Аккорды не распознаны")
    draft = ScoreDraft(
        title=title or info["title"],
        artist=artist or info["artist"],
        duration=round(duration, 3),
        tempo=round(grid.tempo, 2),
        timeSignature=grid.time_signature,
        key=key,
        beats=[round(float(b), 3) for b in grid.beats],
        downbeats=grid.downbeats,
        chords=found,
        sections=parts,
        lyrics=lines,
        language=lang,
        tracks=tracks,
        stems=names,
        warnings=warnings,
    )
    meter.finish()
    return draft


def _present(env: np.ndarray, mix_db: float) -> bool:
    """An instrument that is really there, not separation residue."""
    top = float(np.percentile(env, 98))
    return top > max(SILENT_DB, mix_db - 26)


def _write_stems(stems: dict[str, np.ndarray], folder: Path) -> dict[str, str]:
    folder.mkdir(exist_ok=True)
    names = {}
    for name, data in stems.items():
        if audio.rms_db(data) < -65:
            continue
        audio.encode_m4a(data, folder / f"{name}.m4a")
        names[name] = f"{name}.m4a"
    return names


def _tracks(stems, envelopes, present, grid, meter) -> list[Track]:
    from .engines import drums, notes_hrt, separation

    out = []
    plan = [k for k in ("vocals", "guitar", "piano", "bass", "other", "drums") if k in present]
    for i, name in enumerate(plan):
        env = envelopes[name]
        if name == "drums":
            raw = drums.decode(drums.activations(audio.mono(stems[name], audio.RATE)))
            raw = notes.apply_loudness(notes.drop_silent(raw, env, HOP), env, HOP)
        else:
            m16 = audio.mono(stems[name], 16000)
            if name == "vocals":
                from .engines import melody

                raw = melody.transcribe(m16)
            else:
                kind = {"other": "piano"}.get(name, name)
                raw = notes_hrt.transcribe(m16, kind)
            raw = notes.apply_loudness(notes.drop_silent(raw, env, HOP), env, HOP)
            raw = notes.clean(raw, name)
        meter.part((i + 1) / len(plan))
        if len(raw) < 4:
            continue
        out.append(
            Track(
                id=name,
                name=midi.NAMES[name],
                instrument=name,
                program=midi.PROGRAMS[name],
                notes=notes.to_notes(raw, grid),
            )
        )
    separation.free()
    return out


def _lyrics(stem: np.ndarray, env: np.ndarray, language: str | None):
    from .engines import lyrics_asr

    floor = max(float(np.percentile(env, 95)) - 30, -55)
    voiced = env > floor
    chunks = lyrics.passages(voiced, HOP)
    segments, lang = lyrics_asr.transcribe(audio.mono(stem, 16000), chunks, language)
    kept = lyrics.clean(segments, voiced, HOP)
    for s in kept:
        s["words"] = lyrics.snap(s["words"], np.array([]), voiced, HOP)
    return lyrics.lines(kept), lang
