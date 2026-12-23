import {
  type DraftChord,
  type DraftLyricLine,
  type DraftSection,
  type DraftTrack,
  GUITAR_TUNINGS,
  isChord,
  isTempo,
  MAX_BARS,
  MAX_PART_SOURCE,
  MAX_PARTS,
  parsePart,
  type PartInstrument,
  partNotation,
  type ScoreDraft,
  serializePart,
  type SongPart,
  songTuning,
  type SongTuningId,
  type TabBar,
  type TabNote,
  transposeChord,
} from "@chordtune/chord-sheet";
import type * as AlphaTab from "@coderline/alphatab/core";

import { fillBar, type Onset, QUARTER, shapeOf } from "./bar-beats";

type Score = AlphaTab.model.Score;
type Staff = AlphaTab.model.Staff;
type Beat = AlphaTab.model.Beat;
type Note = AlphaTab.model.Note;

/** A bar as it is played, repeats unrolled. */
type PlayedBar = {
  index: number;
  /** How many times the bar was played before. */
  pass: number;
  time: [number, number];
  ticks: number;
  tempo: number;
  start: number;
  end: number;
  /** Beats of the draft: the first one's index and their number. */
  from: number;
  beats: number;
};

/** A score file as the draft of a song, with parts that keep the frets of the file. */
export type ImportedScore = {
  draft: ScoreDraft;
  parts: SongPart[];
  /** Tempo of every bar, in quarter notes a minute. */
  tempos: number[];
  tempo: number;
  capo: number;
  tuning: SongTuningId;
  /** Names of the tracks that could not become parts. */
  skipped: string[];
};

const MIN_NOTES = 4;
/** A chord written once stands for this many bars at most. */
const CHORD_HOLDS = 4;
const TIMES = ["4/4", "3/4", "6/8"] as const;

const SPELLING = { accidental: "sharp", germanH: false } as const;

/** Drums that differ in the kit but not in what a player needs. */
const SAME_DRUM: Record<number, number> = {
  35: 36,
  40: 38,
  44: 42,
  41: 43,
  45: 47,
  48: 50,
  52: 49,
  55: 49,
  57: 49,
  53: 51,
  59: 51,
};

function playedBars(score: Score, alphaTab: typeof AlphaTab): PlayedBar[] {
  const { midi } = alphaTab;
  const generator = new midi.MidiFileGenerator(
    score,
    null,
    new midi.AlphaSynthMidiFileHandler(new midi.MidiFile()),
  );
  generator.generate();
  const passes = new Map<number, number>();
  const bars: PlayedBar[] = [];
  let sec = 0;
  let from = 0;
  for (const played of generator.tickLookup.masterBars.slice(0, MAX_BARS)) {
    const master = played.masterBar;
    const time: [number, number] = [
      master.timeSignatureNumerator,
      master.timeSignatureDenominator,
    ];
    const ticks = played.end - played.start;
    if (ticks <= 0) {
      continue;
    }
    const changes = played.tempoChanges.map(({ tick, tempo }) => ({
      at: Math.max(0, tick - played.start),
      tempo,
    }));
    let length = 0;
    changes.forEach(({ at, tempo }, i) => {
      const until = changes[i + 1]?.at ?? ticks;
      length += (((until - at) / QUARTER) * 60) / tempo;
    });
    length ||= ((ticks / QUARTER) * 60) / (score.tempo || 120);
    // A draft counts quarter notes, or eighths where the meter does.
    const unit = time[1] >= 8 ? QUARTER / 2 : QUARTER;
    const beats = Math.max(1, Math.round(ticks / unit));
    const pass = passes.get(master.index) ?? 0;
    passes.set(master.index, pass + 1);
    bars.push({
      index: master.index,
      pass,
      time,
      ticks,
      tempo: ((ticks / QUARTER) * 60) / length,
      start: sec,
      end: sec + length,
      from,
      beats,
    });
    sec += length;
    from += beats;
  }
  return bars;
}

/** The value that lasts longest. */
function prevailing<T extends string | number>(
  bars: readonly PlayedBar[],
  value: (bar: PlayedBar) => T,
): T | undefined {
  const lengths = new Map<T, number>();
  for (const bar of bars) {
    const key = value(bar);
    lengths.set(key, (lengths.get(key) ?? 0) + bar.ticks);
  }
  return [...lengths].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function instrumentOf(staff: Staff): PartInstrument {
  const { track } = staff;
  const { program } = track.playbackInfo;
  if (staff.isPercussion || track.isPercussion) {
    return "drums";
  }
  if (/voc|voice|vox|sing|lyric|вокал|голос/i.test(track.name)) {
    return "vocals";
  }
  if (program >= 24 && program <= 31) {
    return "guitar";
  }
  if (program >= 32 && program <= 39) {
    return "bass";
  }
  if (program <= 7) {
    return "piano";
  }
  return program >= 52 && program <= 54 ? "vocals" : "other";
}

/** Tuning, thickest string first, as it sounds; empty for what is not played on frets. */
function stringsOf(staff: Staff, instrument: PartInstrument): number[] {
  const { program } = staff.track.playbackInfo;
  const fretted =
    instrument === "guitar" ||
    instrument === "bass" ||
    // Sitar, banjo, shamisen, koto.
    (instrument === "other" && program >= 104 && program <= 107);
  const strings = fretted
    ? staff.tuning.map((midi) => midi - staff.transpositionPitch).reverse()
    : [];
  return strings.length >= 3 &&
    strings.length <= 8 &&
    strings.every((midi) => midi >= 12 && midi <= 96)
    ? strings
    : [];
}

function drumOf(note: Note): number {
  const midi = note.realValue;
  return SAME_DRUM[midi] ?? (midi >= 27 && midi <= 87 ? midi : 38);
}

/** Its MIDI note with the capo and the octave the instrument sounds in. */
const soundOf = (note: Note) => Math.min(127, Math.max(0, note.realValue));

/** Bend heights without the points that repeat the one before. */
function bendOf(note: Note): number[] | undefined {
  if (!note.hasBend || !note.bendPoints) {
    return undefined;
  }
  const values = note.bendPoints
    .map(({ value }) => Math.max(0, Math.round(value)))
    .filter((value, i, all) => value !== all[i - 1]);
  return values.some((value) => value > 0) ? values : undefined;
}

function toNote(note: Note, strings: readonly number[]): TabNote | null {
  const { slideOutType, vibrato, beat } = note;
  const bend = bendOf(note);
  const effects = {
    ...(note.isHammerPullOrigin && { hammer: true as const }),
    // Slides to the next note; those that only fall off have nowhere to lead.
    ...((slideOutType === 1 || slideOutType === 2) && { slide: true as const }),
    ...(bend && { bend }),
    ...((vibrato > 0 || beat.vibrato > 0) && { vibrato: true as const }),
  };
  if (note.isPercussion) {
    return { string: 0, fret: 0, tie: false, effects: {}, pitch: drumOf(note) };
  }
  if (strings.length === 0) {
    const pitch = soundOf(note);
    return {
      string: 0,
      fret: 0,
      tie: note.isTieDestination,
      effects: {},
      pitch,
    };
  }
  const string = strings.length - note.string + 1;
  if (string < 1 || string > strings.length || note.fret > 24) {
    return null;
  }
  return {
    string,
    fret: note.isDead ? "x" : note.fret,
    tie: note.isTieDestination && !note.isDead,
    effects,
  };
}

const realBeats = (beats: readonly Beat[]) =>
  beats.filter((beat) => beat.graceType === 0 && !beat.isEmpty);

const lyricOf = (beat: Beat, pass: number): string | null => {
  const lines = beat.lyrics?.filter((line) => line.trim()) ?? [];
  const text = beat.lyrics?.[pass]?.trim() || lines[0];
  return text?.trim() || null;
};

/** What the voices of one bar play, in ticks from its start. */
function onsetsOf(
  staff: Staff,
  bar: PlayedBar,
  strings: readonly number[],
): Onset[] {
  const voices = staff.bars[bar.index]?.voices ?? [];
  return voices.flatMap((voice) =>
    realBeats(voice.beats).map((beat) => ({
      start: beat.displayStart,
      end: beat.displayStart + beat.displayDuration,
      notes: beat.notes.flatMap((note) => toNote(note, strings) ?? []),
      text: beat.text?.trim().slice(0, 60) || null,
      syllable: lyricOf(beat, bar.pass),
      palmMute: beat.notes.some((note) => note.isPalmMute),
      letRing: beat.notes.some((note) => note.isLetRing),
    })),
  );
}

/** Beats as written when the bar has one voice of plain durations, else rebuilt to fit. */
function toBar(onsets: Onset[], bar: PlayedBar): TabBar {
  const sorted = [...onsets].sort((a, b) => a.start - b.start);
  let at = 0;
  const asWritten = sorted.every((onset) => {
    const follows = Math.abs(onset.start - at) < 0.5;
    at = onset.end;
    return follows && shapeOf(onset.end - onset.start);
  });
  const beats =
    asWritten && Math.abs(at - bar.ticks) < 0.5
      ? sorted.map((onset) => {
          const shape = shapeOf(onset.end - onset.start);
          return {
            quarters: (onset.end - onset.start) / QUARTER,
            duration: shape?.duration ?? 4,
            dotted: shape?.dotted ?? false,
            tuplet: shape?.tuplet ?? null,
            notes: onset.notes,
            text: onset.text ?? null,
            syllable: onset.syllable ?? null,
            palmMute: onset.palmMute ?? false,
            letRing: onset.letRing ?? false,
          };
        })
      : fillBar(onsets, bar.ticks);
  return { beats, repeatOpen: false, repeatClose: null };
}

/** `[7, 8]`, or for a pickup bar the time that its real length makes. */
function writtenTime({ time, ticks }: PlayedBar): [number, number] {
  if (Math.abs((time[0] * 4 * QUARTER) / time[1] - ticks) < 0.5) {
    return time;
  }
  for (const unit of [4, 8, 16, 32]) {
    const count = (ticks * unit) / (4 * QUARTER);
    if (Math.abs(count - Math.round(count)) < 1e-6 && count <= 16) {
      return [Math.round(count), unit];
    }
  }
  return time;
}

function toPart(
  staff: Staff,
  bars: readonly PlayedBar[],
  { id, name, instrument }: Pick<SongPart, "id" | "name" | "instrument">,
): SongPart | null {
  const { playbackInfo } = staff.track;
  const strings = stringsOf(staff, instrument);
  const times = bars.map(writtenTime);
  const time = times[bars.findIndex((bar) => bar.pass === 0)] ?? [4, 4];
  const usual =
    prevailing(bars, (bar) => writtenTime(bar).join("/"))
      ?.split("/")
      .map(Number) ?? time;
  const blockTime: [number, number] = [usual[0] ?? 4, usual[1] ?? 4];
  const part: SongPart = {
    id,
    name,
    instrument,
    program: Math.min(127, Math.max(0, playbackInfo.program)),
    strings,
    capo:
      strings.length > 0
        ? Math.min(12, Math.max(0, Math.round(staff.capo)))
        : 0,
    volume: Math.min(1, Math.max(0, playbackInfo.volume / 16)),
    pan: Math.min(1, Math.max(-1, (playbackInfo.balance - 8) / 8)),
    preset: null,
    source: "",
  };
  const block = {
    tempo: null,
    time: blockTime,
    bars: bars.map((bar, i) => {
      const own = times[i] ?? blockTime;
      return {
        ...toBar(onsetsOf(staff, bar, strings), bar),
        ...(own.join() !== blockTime.join() && { time: own }),
      };
    }),
    playOrder: bars.map((_, i) => i),
  };
  part.source = serializePart(block, partNotation(part));
  // Only what will be read back the same may be saved.
  return part.source.length <= MAX_PART_SOURCE &&
    parsePart(part).block.bars.length === bars.length
    ? part
    : null;
}

const beatAt = (bar: PlayedBar, tick: number) =>
  bar.from + (tick / bar.ticks) * bar.beats;
const secAt = (bar: PlayedBar, tick: number) =>
  bar.start + (tick / bar.ticks) * (bar.end - bar.start);

const span = (bar: PlayedBar, start: number, end: number) => ({
  start: secAt(bar, start),
  end: secAt(bar, end),
  startBeat: beatAt(bar, start),
  endBeat: beatAt(bar, end),
});

/** Every note of the staff as it sounds. */
function draftTrack(
  staff: Staff,
  bars: readonly PlayedBar[],
  { id, name, instrument }: Pick<SongPart, "id" | "name" | "instrument">,
): DraftTrack {
  return {
    id,
    name,
    instrument,
    program: staff.track.playbackInfo.program,
    notes: bars.flatMap((bar) =>
      (staff.bars[bar.index]?.voices ?? []).flatMap((voice) =>
        realBeats(voice.beats).flatMap((beat) =>
          beat.notes
            .filter((note) => !note.isDead)
            .map((note) => ({
              ...span(
                bar,
                beat.displayStart,
                Math.min(bar.ticks, beat.displayStart + beat.displayDuration),
              ),
              pitch: instrument === "drums" ? drumOf(note) : soundOf(note),
              velocity: 0.8,
            })),
        ),
      ),
    ),
  };
}

/** `Am (III)`, `C/G` → the chord, or null for a name of something else. */
function chordName(name: string | undefined): string | null {
  const text = name?.replace(/\(.*?\)|\s+/g, "") ?? "";
  return text && isChord(text) ? text : null;
}

/** Chords written over the staves, from the staff that has most of them. */
function writtenChords(
  staves: readonly Staff[],
  bars: readonly PlayedBar[],
): DraftChord[] {
  const perStaff = staves.map((staff) =>
    bars.flatMap((bar, index) =>
      (staff.bars[bar.index]?.voices ?? []).flatMap((voice) =>
        realBeats(voice.beats).flatMap((beat) => {
          const chord = chordName(beat.chord?.name);
          return chord ? [{ bar, index, at: beat.displayStart, chord }] : [];
        }),
      ),
    ),
  );
  const marks = perStaff.reduce<(typeof perStaff)[number]>(
    (best, list) => (list.length > best.length ? list : best),
    [],
  );
  return marks.map(({ bar, index, at, chord }, i) => {
    const next = marks[i + 1];
    const last = bars[Math.min(bars.length, index + CHORD_HOLDS) - 1] ?? bar;
    const near = next && next.index < index + CHORD_HOLDS;
    return {
      chord,
      confidence: 1,
      start: secAt(bar, at),
      startBeat: beatAt(bar, at),
      end: near ? secAt(next.bar, next.at) : last.end,
      endBeat: near ? beatAt(next.bar, next.at) : last.from + last.beats,
    };
  });
}

/** Syllables of the staff that sings most, joined to words and broken at pauses. */
function lyricsOf(
  staves: readonly Staff[],
  bars: readonly PlayedBar[],
): DraftLyricLine[] {
  const sung = staves
    .map((staff) =>
      bars.flatMap((bar) =>
        realBeats(staff.bars[bar.index]?.voices[0]?.beats ?? []).flatMap(
          (beat) => {
            const text = lyricOf(beat, bar.pass);
            return text
              ? [
                  {
                    text,
                    ...span(
                      bar,
                      beat.displayStart,
                      beat.displayStart + beat.displayDuration,
                    ),
                  },
                ]
              : [];
          },
        ),
      ),
    )
    .reduce((best, list) => (list.length > best.length ? list : best), []);

  const lines: DraftLyricLine[] = [];
  let open = false;
  let last = -Infinity;
  for (const { text, start, end, startBeat, endBeat } of sung) {
    const joins = text.endsWith("-");
    const clean = joins ? text.slice(0, -1) : text;
    let line = lines.at(-1);
    if (!line || (!open && startBeat - last > 1.5)) {
      line = { start, end, text: "", words: [] };
      lines.push(line);
    }
    const word = line.words.at(-1);
    if (open && word) {
      word.text += clean;
      word.end = end;
    } else if (clean) {
      line.words.push({ text: clean, start, end });
    }
    line.end = end;
    open = joins;
    last = endBeat;
  }
  return lines
    .filter((line) => line.words.length > 0)
    .map((line) => ({
      ...line,
      text: line.words.map((word) => word.text).join(" "),
    }));
}

function sectionsOf(score: Score, bars: readonly PlayedBar[]): DraftSection[] {
  const starts = bars.flatMap((bar) => {
    const section = score.masterBars[bar.index]?.section;
    const label = (section?.text || section?.marker || "").trim();
    return label ? [{ bar, label: label.slice(0, 60) }] : [];
  });
  const end = bars.at(-1);
  return starts.map(({ bar, label }, i) => {
    const next = starts[i + 1]?.bar;
    return {
      label,
      start: bar.start,
      startBeat: bar.from,
      end: next?.start ?? end?.end ?? bar.end,
      endBeat: next?.from ?? (end ? end.from + end.beats : bar.from),
    };
  });
}

function tuningOf(strings: readonly number[]): SongTuningId {
  const known = Object.entries(GUITAR_TUNINGS).find(
    ([, tuning]) => tuning.join() === strings.join(),
  );
  return (known?.[0] as SongTuningId | undefined) ?? "standard";
}

const noteCount = (staff: Staff) =>
  staff.bars
    .flatMap((bar) => bar.voices)
    .flatMap((voice) => voice.beats)
    .reduce((sum, beat) => sum + beat.notes.length, 0);

/** Reads a parsed score. `alphaTab` is passed in: the library is loaded only when needed. */
export function importScore(
  score: Score,
  alphaTab: typeof AlphaTab,
): ImportedScore {
  const bars = playedBars(score, alphaTab);
  const written = score.tracks.flatMap((track) => track.staves);
  const enough = written.some((staff) => noteCount(staff) >= MIN_NOTES)
    ? MIN_NOTES
    : 1;
  const staves = written.filter((staff) => noteCount(staff) >= enough);
  const counts = new Map<PartInstrument, number>();
  const named = staves.map((staff) => {
    const instrument = instrumentOf(staff);
    const count = (counts.get(instrument) ?? 0) + 1;
    counts.set(instrument, count);
    return {
      staff,
      about: {
        id: `${instrument}-${count}`,
        name: staff.track.name.trim().slice(0, 60) || `${instrument} ${count}`,
        instrument,
      },
    };
  });

  const parts: SongPart[] = [];
  const skipped: string[] = [];
  for (const { staff, about } of named) {
    const part = parts.length < MAX_PARTS ? toPart(staff, bars, about) : null;
    if (part) {
      parts.push(part);
    } else {
      skipped.push(about.name);
    }
  }

  // The song is written for its first guitar: chords are the shapes it plays.
  const guitar = parts.find((part) => part.instrument === "guitar");
  const tuning = tuningOf(guitar?.strings ?? []);
  const capo = guitar?.capo ?? 0;
  const raise = capo + songTuning(tuning).shift;

  const last = bars.at(-1);
  const time = prevailing(bars, (bar) => bar.time.join("/")) ?? "4/4";
  const tempo = Math.round(
    prevailing(bars, (bar) => Math.round(bar.tempo)) ?? score.tempo,
  );
  const timeSignature =
    TIMES.find((known) => known === time) ??
    (/^(9|12)\/8$/.test(time) ? "6/8" : "4/4");
  return {
    draft: {
      version: 1,
      title: score.title.trim() || null,
      artist: (score.artist || score.words || "").trim() || null,
      duration: last?.end ?? 0,
      tempo: timeSignature === "6/8" ? tempo * 2 : tempo,
      timeSignature,
      key: null,
      beats: [
        ...bars.flatMap((bar) =>
          Array.from({ length: bar.beats }, (_, i) =>
            secAt(bar, (i / bar.beats) * bar.ticks),
          ),
        ),
        last?.end ?? 0,
      ],
      downbeats: bars.map((bar) => bar.from),
      // Names in a file are the shapes of the hand; a draft holds what sounds.
      chords: writtenChords(staves, bars).map((mark) => ({
        ...mark,
        chord: transposeChord(mark.chord, raise, SPELLING),
      })),
      sections: sectionsOf(score, bars),
      lyrics: lyricsOf(staves, bars),
      language: null,
      tracks: named.map(({ staff, about }) => draftTrack(staff, bars, about)),
      stems: {},
      warnings: [],
    },
    parts,
    tempos: bars.map((bar) => bar.tempo),
    tempo: isTempo(tempo) ? tempo : 120,
    capo,
    tuning,
    skipped,
  };
}
