"""ScoreDraft: the JSON contract between the transcriber and the rest of ChordTune."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

TimeSignature = Literal["4/4", "3/4", "6/8"]
Instrument = Literal["guitar", "bass", "drums", "piano", "vocals", "other"]
SectionKind = Literal["intro", "verse", "chorus", "bridge", "instrumental", "outro"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Chord(Strict):
    start: float
    end: float
    startBeat: float = Field(description="Index into beats, fractional between beats")
    endBeat: float
    chord: str = Field(description="Am, F#m7, Csus4, Bdim, C/E")
    confidence: float = Field(ge=0, le=1)


class Section(Strict):
    start: float
    end: float
    startBeat: float
    endBeat: float
    label: str
    kind: SectionKind | None = Field(default=None, description="Language-neutral label")


class Word(Strict):
    start: float
    end: float
    text: str


class LyricLine(Strict):
    start: float
    end: float
    text: str
    words: list[Word] = []


class Note(Strict):
    start: float
    end: float
    startBeat: float = Field(description="Quantised to the beat grid")
    endBeat: float
    pitch: int = Field(ge=0, le=127)
    velocity: float = Field(ge=0, le=1)


class BeatRange(Strict):
    startBeat: float
    endBeat: float


class Track(Strict):
    id: str
    name: str
    instrument: Instrument
    program: int = Field(ge=0, le=127, description="GM program, 0 for drums")
    notes: list[Note] = []
    weak: list[BeatRange] = Field(
        default=[],
        description="Bars where it plays but its notes could not be made out: a rough guess at best",
    )


class ScoreDraft(Strict):
    version: Literal[1] = 1
    title: str | None = None
    artist: str | None = None
    youtubeId: str | None = Field(default=None, description="The video it was made from")
    duration: float
    tempo: float = Field(description="Entries of beats per minute (median)")
    timeSignature: TimeSignature = "4/4"
    key: str | None = Field(default=None, description="C, F#, Am, Bbm")
    beats: list[float] = Field(description="Seconds; one entry per denominator unit of the meter")
    downbeats: list[int] = Field(description="Indices into beats where a bar starts")
    chords: list[Chord] = []
    sections: list[Section] = []
    lyrics: list[LyricLine] = []
    lyricsSource: Literal["lrclib", "whisper", "midi"] | None = Field(
        default=None, description="lrclib: published words, timed to this recording"
    )
    language: str | None = None
    tracks: list[Track] = []
    stems: dict[str, str] = {}
    warnings: list[str] = []


def write_schema(path: Path) -> None:
    schema = ScoreDraft.model_json_schema()
    path.write_text(json.dumps(schema, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    write_schema(Path(__file__).parents[2] / "schema.json")
