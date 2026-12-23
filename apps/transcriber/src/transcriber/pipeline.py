"""One song in, a ScoreDraft and its files out."""

from __future__ import annotations

import logging
import shutil
import tempfile
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise
from pathlib import Path

import numpy as np

from . import audio, chords, config, known, lyrics, midi, notes, sections, tone
from .config import MAX_SECONDS
from .grid import Grid, align_to_harmony, build_grid, downbeat_probability, track_beats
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
    "notes": 0.26,  # and lyrics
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
    youtube: str | None = None,
    stems: Path | None = None,
) -> ScoreDraft:
    """Writes draft.json, preview.mid and, for audio, source.m4a and stems/*.m4a into `out`.

    `stems`: a folder of stems from an earlier run, used instead of separating again.
    """
    out.mkdir(parents=True, exist_ok=True)
    if is_midi(source):
        draft = from_midi(source, title, artist)
    else:
        draft = from_audio(source, out, title, artist, language, progress, stems)
    draft.youtubeId = youtube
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
    rows = [
        {"words": line, "start": line[0]["start"], "end": line[-1]["end"], "text": ""}
        for line in midi.lyric_lines(data["lyrics"])
    ]
    lines = lyrics.lines(rows, max_words=99, pause=99)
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
        sections=sections.build(grid, found, lines, {}, HOP),
        lyrics=lines,
        lyricsSource="midi" if lines else None,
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
    earlier: Path | None = None,
) -> ScoreDraft:
    from .engines import beats as beat_engine
    from .engines import chordnet, separation

    meter = _Meter(progress)
    warnings: list[str] = []
    meter.start("decode")
    info = audio.probe(source)
    title, artist = title or info["title"], artist or info["artist"]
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
    if earlier:
        stems, names = _reuse_stems(earlier, out / "stems", len(mix))
    else:
        stems = separation.separate(mix, meter.part)
        names = _write_stems(stems, out / "stems")
    envelopes = {k: audio.envelope_db(audio.mono(v, 16000), 16000, HOP) for k, v in stems.items()}
    present = {k for k, v in stems.items() if _present(envelopes[k], audio.rms_db(mix))}

    meter.start("chords")
    harmony = sum(stems[k] for k in ("guitar", "bass", "piano", "other"))
    views = [chordnet.probabilities(mix22)]
    if audio.rms_db(harmony) > -50:
        views.append(chordnet.probabilities(audio.mono(harmony, 22050)))
    probs = [sum(v) / len(views) for v in zip(*views, strict=True)]
    change = chords.harmonic_change(probs, chordnet.FPS)

    times = align_to_harmony(track_beats(beat, down, beat_engine.FPS), change, chordnet.FPS)
    bars = downbeat_probability(down, times, beat_engine.FPS, change, chordnet.FPS)
    grid = build_grid(times, bars, duration)
    warnings += grid.warnings

    # Notes are computed on the CPU and the lyrics on the GPU, so with a GPU they run together.
    meter.start("notes")
    with ThreadPoolExecutor(1) as pool:
        pending = pool.submit(_raw_notes, stems, envelopes, present, meter)
        if config.device() == "cpu":
            pending.exception()
        lines, lang, blocks = [], None, None
        if "vocals" in present:
            lines, lang, blocks = _lyrics(
                stems["vocals"], envelopes["vocals"], language, title, artist
            )
        raw = pending.result()
    weights = np.zeros(12)
    for name in ("guitar", "piano", "bass", "other"):
        for n in raw.get(name, []):
            weights[n["pitch"] % 12] += min(n["end"] - n["start"], 2)
    level = audio.envelope_db(audio.mono(mix, 16000), 16000, HOP)
    found, key = chords.decode(
        probs,
        chordnet.FPS,
        grid,
        bass=raw.get("bass"),
        silent=_silent_beats(level, grid),
        pitch_weights=weights,
    )

    quiet = "guitar" in stems and audio.rms_db(stems["vocals"]) < audio.rms_db(stems["guitar"]) - 6
    if not lines and quiet:  # the separator heard a voice in a solo guitar
        raw.pop("vocals", None)
        present.discard("vocals")
    weak = _repair(raw, stems, envelopes, found, grid)
    tracks = _tracks(raw, grid, weak)
    for t in tracks:
        if t.instrument == "guitar":
            t.program = tone.guitar_program(
                audio.mono(stems["guitar"], tone.RATE), "drums" in present
            )
    if not lines:
        lang = None
    if "vocals" in present and not lines:
        warnings.append("Голос слышен, но слова разобрать не удалось")

    meter.start("finish")
    parts = sections.build(grid, found, lines, envelopes, HOP, blocks)
    if not found:
        warnings.append("Аккорды не распознаны")
    draft = ScoreDraft(
        title=title,
        artist=artist,
        duration=round(duration, 3),
        tempo=round(grid.tempo, 2),
        timeSignature=grid.time_signature,
        key=key,
        beats=[round(float(b), 3) for b in grid.beats],
        downbeats=grid.downbeats,
        chords=found,
        sections=parts,
        lyrics=lines,
        lyricsSource=None if not lines else "lrclib" if blocks else "whisper",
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


def _reuse_stems(earlier: Path, folder: Path, size: int) -> tuple[dict, dict[str, str]]:
    """Stems of an earlier run and their file names. A stem that was silent has no file."""
    from .engines import separation

    folder.mkdir(exist_ok=True)
    stems, names = {}, {}
    for name in separation.STEMS:
        data = np.zeros((size, 2), dtype=np.float32)
        file = earlier / f"{name}.m4a"
        if file.exists():
            with tempfile.TemporaryDirectory(prefix="transcriber-") as tmp:
                found = audio.decode(file, Path(tmp) / "stem.wav", MAX_SECONDS)[:size]
            data[: len(found)] = found
            shutil.copyfile(file, folder / file.name)
            names[name] = file.name
        stems[name] = data
    return stems, names


def _silent_beats(level: np.ndarray, grid: Grid) -> np.ndarray:
    floor = float(np.percentile(level, 90)) - 35
    edges = (grid.beats / HOP).astype(int)
    return np.array(
        [level[a : max(b, a + 1)].max(initial=-90) < floor for a, b in pairwise(edges)], dtype=bool
    )


def _raw_notes(stems, envelopes, present, meter) -> dict[str, list[dict]]:
    """Cleaned notes in seconds for every instrument that plays."""
    from .engines import drums, melody, notes_hrt, separation

    out = {}
    plan = [k for k in ("vocals", "guitar", "piano", "bass", "other", "drums") if k in present]
    for i, name in enumerate(plan):
        env = envelopes[name]
        if name == "drums":
            raw = drums.decode(drums.activations(audio.mono(stems[name], audio.RATE)))
        elif name == "vocals":
            raw = melody.transcribe(audio.mono(stems[name], 16000))
        else:
            kind = {"other": "piano"}.get(name, name)
            raw = notes_hrt.transcribe(audio.mono(stems[name], 16000), kind)
        raw = notes.apply_loudness(notes.drop_silent(raw, env, HOP), env, HOP)
        if name != "drums":
            raw = notes.clean(raw, name)
        out[name] = raw
        meter.part((i + 1) / len(plan))
    separation.free()
    return out


def _repair(raw, stems, envelopes, found, grid: Grid) -> dict[str, list[tuple[int, int]]]:
    """Fills the bars where an instrument plays but its model heard little, and lists them.

    That happens with strong distortion. Basic Pitch is less precise, but still hears it.
    """
    from .engines import melody

    out = {}
    for name in ("guitar", "piano", "other"):
        if name not in raw:
            continue
        out[name] = notes.weak_bars(raw[name], envelopes[name], HOP, grid)
        if out[name]:
            env = envelopes[name]
            rough = melody.transcribe(audio.mono(stems[name], 16000), 0.35, 0.25)
            rough = notes.apply_loudness(notes.drop_silent(rough, env, HOP), env, HOP)
            filled = notes.fill_weak(raw[name], rough, out[name], found, grid)
            raw[name] = notes.clean(filled, name)
    return out


def _tracks(raw: dict[str, list[dict]], grid: Grid, weak: dict | None = None) -> list[Track]:
    return [
        Track(
            id=name,
            name=midi.NAMES[name],
            instrument=name,
            program=midi.PROGRAMS[name],
            notes=notes.to_notes(items, grid),
            weak=[{"startBeat": a, "endBeat": b} for a, b in (weak or {}).get(name, [])],
        )
        for name, items in raw.items()
        if len(items) >= 4
    ]


def _lyrics(stem, env, language: str | None, title: str | None, artist: str | None):
    """Lines, language and, when the words are the published ones, the stanza of each line."""
    from .engines import lyrics_asr

    floor = max(float(np.percentile(env, 95)) - 30, -55)
    voiced = env > floor
    chunks = lyrics.passages(voiced, HOP)
    voice = audio.mono(stem, 16000)
    segments, lang = lyrics_asr.transcribe(voice, chunks, language)
    kept = lyrics.clean(segments, voiced, HOP)
    for s in kept:
        s["words"] = lyrics.snap(s["words"], np.array([]), voiced, HOP)
    heard = lyrics.lines(kept)
    if config.LRCLIB and title and artist and chunks:
        words = [w for s in kept for w in s["words"]]
        duration = len(env) * HOP
        align = lyrics_asr.aligner(voice, lang)
        for text in known.search(artist, title, duration):
            fitted = known.fit(text, words, voiced, HOP, duration, chunks, align)
            if fitted:
                fitted = known.merge(fitted, heard)
                return fitted.lines, lang, fitted.blocks
    return heard, lang, None
