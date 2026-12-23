import {
  ALPHATEX_END,
  ALPHATEX_START,
  parse,
  TAB_END,
  TAB_START,
} from "./parse";
import {
  BASS_STRINGS,
  isSongPart,
  isSongRecording,
  MAX_PARTS,
  PART_DEFAULTS,
  PART_INSTRUMENTS,
  type PartInstrument,
  type SongPart,
  type SongRecording,
} from "./part";
import { parsePart } from "./part-source";
import { parsePitch, pitchName } from "./pitch";
import {
  isRhythm,
  parsePickNotation,
  parseStrumNotation,
  type Rhythm,
  type RhythmDraft,
  type RhythmKind,
  type Step,
  type StringRef,
  type Stroke,
  type TimeSignature,
} from "./rhythm";
import { RHYTHM_PRESETS } from "./rhythm-presets";
import { chordKey, isShape, type Shape, type Voicings } from "./shape";
import { isTempo, MAX_TEMPO, MIN_TEMPO } from "./tempo";
import { GUITAR_TUNINGS, isSongTuningId, type SongTuningId } from "./tuning";
import type { Diagnostic } from "./types";
import { validate } from "./validate";

/** Everything a song is, as one text file holds it. See SYNTAX.md. */
export type SongText = {
  title: string;
  artist: string;
  key: string | null;
  capo: number | null;
  tempo: number | null;
  tuning: SongTuningId;
  notes: string;
  content: string;
  rhythms: Rhythm[];
  voicings: Voicings;
  parts: SongPart[];
  recording: SongRecording | null;
};

const PART_START_RE = /^\{start_of_part:?\s*(.*?)\s*\}$/;
const PART_END = "{end_of_part}";
const NOTES_START = "{start_of_notes}";
const NOTES_END = "{end_of_notes}";
const RECORDING_START = "{start_of_recording}";
const RECORDING_END = "{end_of_recording}";
const DIRECTIVE_RE = /^\{\s*([\p{L}_]+)(?:\s+([^:}]+?))?\s*:\s*(.*?)\s*\}$/u;
const FIELD_RE = /^\s*(\p{L}+)\s*:\s*(.*?)\s*$/u;
const YOUTUBE_RE =
  /(?:v=|youtu\.be\/|embed\/|shorts\/|^)([\w-]{11})(?:[?&#]|$)/;
const BARS_A_LINE = 8;
const MAX_CAPO = 12;
const MAX_STRINGS = 6;

/** Names of the fields in the text; the Russian ones are for those who write by hand. */
const FIELDS: Record<string, string> = {
  title: "title",
  название: "title",
  artist: "artist",
  исполнитель: "artist",
  key: "key",
  тональность: "key",
  capo: "capo",
  каподастр: "capo",
  каподастер: "capo",
  tempo: "tempo",
  темп: "tempo",
  tuning: "tuning",
  строй: "tuning",
  notes: "notes",
  заметки: "notes",
  rhythm: "rhythm",
  ритм: "rhythm",
  бой: "rhythm",
  перебор: "rhythm",
  shape: "shape",
  аппликатура: "shape",
  name: "name",
  имя: "name",
  instrument: "instrument",
  инструмент: "instrument",
  program: "program",
  strings: "strings",
  струны: "strings",
  volume: "volume",
  громкость: "volume",
  pan: "pan",
  панорама: "pan",
  preset: "preset",
  пресет: "preset",
  youtube: "youtube",
  transcription: "transcription",
};
const SONG_FIELDS = new Set([
  "title",
  "artist",
  "key",
  "capo",
  "tempo",
  "tuning",
  "notes",
  "rhythm",
  "shape",
]);

const INSTRUMENT_WORDS: readonly [RegExp, PartInstrument][] = [
  [/bass|бас/i, "bass"],
  [/guitar|гитар/i, "guitar"],
  [/drum|ударн|барабан/i, "drums"],
  [/piano|keys|клавиш|пиан|рояль/i, "piano"],
  [/voc|voice|голос|вокал/i, "vocals"],
];
const DEFAULT_VOLUME = 0.8;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// Rhythms

const STROKE_SYMBOLS: Record<Stroke, string> = {
  D: "↓",
  U: "↑",
  d: "⇣",
  u: "⇡",
  x: "x",
};
const STROKE_NAMES: Record<string, Stroke> = {
  "↓": "D",
  "↑": "U",
  "⇣": "d",
  "⇡": "u",
  D: "D",
  U: "U",
  d: "d",
  u: "u",
  x: "x",
  х: "x",
  "×": "x",
};
const STEP_RE = /^(>?)([↓↑⇣⇡DUduxх×]?)((?:[BБб]'?|[1-6])*)$/;
const KIND_WORDS: Record<string, RhythmKind> = {
  бой: "strum",
  strum: "strum",
  перебор: "pick",
  pick: "pick",
};
const TIME_WORDS: readonly TimeSignature[] = ["4/4", "3/4", "6/8"];

function stepText(step: Step): string {
  const strings = (step?.strings ?? [])
    .map((ref) => (ref === "B" ? "Б" : ref === "B'" ? "Б'" : String(ref)))
    .join("");
  const stroke = step?.stroke ? STROKE_SYMBOLS[step.stroke] : "";
  return stroke || strings
    ? `${step?.accent ? ">" : ""}${stroke}${strings}`
    : "·";
}

function parseSteps(text: string): Step[] | null {
  const steps: Step[] = [];
  for (const token of text.split(/[\s|]+/).filter(Boolean)) {
    if (/^[·.\-–—]$/.test(token)) {
      steps.push(null);
      continue;
    }
    const [match, accent, stroke = "", strings = ""] =
      STEP_RE.exec(token) ?? [];
    if (match === undefined || (!stroke && !strings)) {
      return null;
    }
    const refs = (strings.match(/[BБб]'?|[1-6]/g) ?? []).map(
      (ref): StringRef =>
        /[1-6]/.test(ref)
          ? (Number(ref) as StringRef)
          : ref.endsWith("'")
            ? "B'"
            : "B",
    );
    const name = STROKE_NAMES[stroke];
    steps.push({
      ...(name && { stroke: name }),
      ...(refs.length > 0 && { strings: refs }),
      ...(accent && { accent: true }),
    });
  }
  return steps.length > 0 ? steps : null;
}

/** `Шестёрка; бой; 4/4; ↓ · ↓ ↑ · ↑ ↓ ↑` */
function rhythmText({ name, kind, time, steps }: Rhythm): string {
  return [
    oneLine(name).replaceAll(";", ","),
    kind === "strum" ? "бой" : "перебор",
    time,
    steps.map(stepText).join(" "),
  ].join("; ");
}

/** The fields of `rhythmText` in any order and number, or the name of a known pattern. */
function parseRhythm(text: string): RhythmDraft | null {
  const fields = text.split(";").map((part) => part.trim());
  const [first = "", second = "", third = "", fourth = ""] = fields;
  const written = parseSteps(fourth);
  if (
    fields.length === 4 &&
    written &&
    KIND_WORDS[second] &&
    TIME_WORDS.includes(third as TimeSignature)
  ) {
    return {
      name: first,
      kind: KIND_WORDS[second],
      time: third as TimeSignature,
      steps: written,
    };
  }
  let name = "";
  let kind: RhythmKind | null = null;
  let time: TimeSignature | null = null;
  let steps: Step[] | null = null;
  for (const field of fields) {
    const pattern = parseSteps(field);
    if (KIND_WORDS[field.toLowerCase()]) {
      kind = KIND_WORDS[field.toLowerCase()] ?? null;
    } else if (TIME_WORDS.includes(field as TimeSignature)) {
      time = field as TimeSignature;
    } else if (pattern) {
      steps = pattern;
    } else if (field) {
      name = field;
    }
  }
  if (steps) {
    const isPick = steps.some((step) => step?.strings && !step.stroke);
    kind ??= isPick ? "pick" : "strum";
    // `Б 3 2 3` alone is the first half of a pattern everyone knows.
    const known =
      fields.length === 1 && isPick ? parsePickNotation(text) : null;
    if (known) {
      return known;
    }
    return {
      name: name || (kind === "pick" ? "Перебор" : "Бой"),
      kind,
      time: time ?? "4/4",
      steps,
    };
  }
  const wanted = name.toLowerCase().replaceAll("ё", "е");
  const preset = RHYTHM_PRESETS.find(
    (candidate) =>
      candidate.id === wanted ||
      candidate.name.toLowerCase().replaceAll("ё", "е") === wanted,
  );
  if (preset) {
    const { id: _id, ...draft } = preset;
    return structuredClone(draft);
  }
  return parsePickNotation(text) ?? parseStrumNotation(text);
}

// Shapes

function parseShape(text: string): Shape | null {
  const tokens = /[\s,-]/.test(text.trim())
    ? text.split(/[\s,-]+/).filter(Boolean)
    : Array.from(text.trim());
  const shape = tokens.map((token) =>
    /^[xх×]$/i.test(token) ? null : /^\d+$/.test(token) ? Number(token) : NaN,
  );
  return isShape(shape, MAX_STRINGS) ? shape : null;
}

// Parts

function defaultStrings(
  instrument: PartInstrument,
  tuning: SongTuningId,
): readonly number[] {
  return instrument === "guitar"
    ? GUITAR_TUNINGS[tuning]
    : instrument === "bass"
      ? BASS_STRINGS
      : [];
}

function partLines(part: SongPart, tuning: SongTuningId): string[] {
  const defaults = PART_DEFAULTS[part.instrument];
  const strings = defaultStrings(part.instrument, tuning);
  const fields: [string, string | null][] = [
    ["name", oneLine(part.name)],
    ["instrument", part.instrument],
    [
      "program",
      part.program === defaults.program ? null : String(part.program),
    ],
    [
      "strings",
      part.strings.join() === strings.join()
        ? null
        : part.strings.map(pitchName).join(" ") || "none",
    ],
    ["capo", part.capo === 0 ? null : String(part.capo)],
    ["volume", part.volume === DEFAULT_VOLUME ? null : String(part.volume)],
    ["pan", part.pan === 0 ? null : String(part.pan)],
    ["preset", part.preset],
  ];
  return [
    `{start_of_part: ${part.id}}`,
    ...fields.flatMap(([name, value]) =>
      value === null ? [] : [`${name}: ${value}`],
    ),
    "",
    ...part.source.split("\n"),
    PART_END,
  ];
}

/** The text of a song. Reading it back gives the same song, but for blank lines at the edges. */
export function serializeSong(song: SongText): string {
  const out: string[] = [];
  const field = (name: string, value: string | number | null) => {
    if (value !== null && value !== "") {
      out.push(
        `{${name}: ${typeof value === "string" ? oneLine(value) : value}}`,
      );
    }
  };
  field("title", song.title);
  field("artist", song.artist);
  field("key", song.key);
  field("capo", song.capo);
  field("tempo", song.tempo);
  field("tuning", song.tuning === "standard" ? null : song.tuning);
  const notes = song.notes.trim();
  if (notes && notes === oneLine(notes)) {
    field("notes", notes);
  }
  for (const rhythm of song.rhythms) {
    out.push(`{rhythm ${rhythm.key}: ${rhythmText(rhythm)}}`);
  }
  for (const [chord, shape] of Object.entries(song.voicings)) {
    out.push(`{shape ${chord}: ${shape.map((fret) => fret ?? "x").join(" ")}}`);
  }
  if (notes && notes !== oneLine(notes)) {
    out.push("", NOTES_START, ...notes.split("\n"), NOTES_END);
  }
  const content = withoutBlankEdges(song.content.split("\n"));
  if (content.length > 0) {
    out.push("", ...content);
  }
  for (const part of song.parts) {
    out.push("", ...partLines(part, song.tuning));
  }
  if (song.recording) {
    const { youtubeId, transcriptionId, barStarts } = song.recording;
    out.push("", RECORDING_START);
    if (youtubeId) {
      out.push(`youtube: ${youtubeId}`);
    }
    if (transcriptionId) {
      out.push(`transcription: ${transcriptionId}`);
    }
    for (let i = 0; i < barStarts.length; i += BARS_A_LINE) {
      out.push(barStarts.slice(i, i + BARS_A_LINE).join(" "));
    }
    out.push(RECORDING_END);
  }
  return `${withoutBlankEdges(out).join("\n")}\n`;
}

function withoutBlankEdges(lines: readonly string[]): string[] {
  const isFull = (line: string) => line.trim() !== "";
  const first = lines.findIndex(isFull);
  return first === -1
    ? []
    : lines.slice(first, lines.findLastIndex(isFull) + 1);
}

type FileLine = { text: string; line: number };

/**
 * Reads a song written by `serializeSong` or by hand. Everything may be left out, blocks may
 * stand in any order. Never throws: what cannot be read is reported at its line and skipped.
 */
export function parseSong(source: string): {
  song: SongText;
  diagnostics: Diagnostic[];
} {
  const diagnostics: Diagnostic[] = [];
  const warn = (line: number, message: string) =>
    diagnostics.push({ line, col: 1, severity: "warning", message });
  const song: SongText = {
    title: "",
    artist: "",
    key: null,
    capo: null,
    tempo: null,
    tuning: "standard",
    notes: "",
    content: "",
    rhythms: [],
    voicings: {},
    parts: [],
    recording: null,
  };
  const lines = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const content: FileLine[] = [];
  const parts: { id: string; line: number; body: FileLine[] }[] = [];

  let i = 0;
  /** Lines up to the one that is `end`; `i` moves to it. */
  const readUntil = (end: string): FileLine[] => {
    const start = i;
    const body: FileLine[] = [];
    for (i++; i < lines.length && lines[i]?.trim() !== end; i++) {
      body.push({ text: lines[i] ?? "", line: i + 1 });
    }
    if (i >= lines.length) {
      diagnostics.push({
        line: start + 1,
        col: 1,
        severity: "error",
        message: `Unclosed ${lines[start]?.trim()}`,
      });
    }
    return body;
  };

  let inHead = true;
  const seen = new Set<string>();
  for (; i < lines.length; i++) {
    const text = lines[i] ?? "";
    const trimmed = text.trim();
    const part = PART_START_RE.exec(trimmed);
    if (part) {
      const line = i + 1;
      parts.push({ id: part[1] ?? "", line, body: readUntil(PART_END) });
      continue;
    }
    if (trimmed === NOTES_START) {
      const body = readUntil(NOTES_END).map((line) => line.text);
      song.notes = [song.notes, body.join("\n").trim()]
        .filter(Boolean)
        .join("\n");
      continue;
    }
    if (trimmed === RECORDING_START) {
      const line = i + 1;
      song.recording = readRecording(readUntil(RECORDING_END), line, warn);
      continue;
    }
    // A tab may hold anything: nothing in it is for us.
    if (trimmed === TAB_START || trimmed === ALPHATEX_START) {
      const end = trimmed === TAB_START ? TAB_END : ALPHATEX_END;
      content.push({ text, line: i + 1 }, ...readUntil(end));
      if (i < lines.length) {
        content.push({ text: lines[i] ?? "", line: i + 1 });
      }
      inHead = false;
      continue;
    }
    const [, name = "", argument, value = ""] =
      DIRECTIVE_RE.exec(trimmed) ?? [];
    const field = FIELDS[name.toLowerCase()];
    // Patterns and shapes are welcome anywhere, the rest only before the words.
    if (
      field &&
      SONG_FIELDS.has(field) &&
      (inHead || field === "rhythm" || field === "shape")
    ) {
      // The first one counts: a text may come with a head of its own inside.
      const isList = ["rhythm", "shape", "notes"].includes(field);
      if (isList || !seen.has(field)) {
        seen.add(field);
        readField(song, field, argument, value, (message) =>
          warn(i + 1, message),
        );
      }
      continue;
    }
    if (trimmed !== "" && !name) {
      inHead = false;
    }
    content.push({ text, line: i + 1 });
  }

  const isFull = ({ text }: FileLine) => text.trim() !== "";
  const first = content.findIndex(isFull);
  const body =
    first === -1 ? [] : content.slice(first, content.findLastIndex(isFull) + 1);
  song.content = body.map(({ text }) => text).join("\n");
  const parsed = parse(song.content);
  for (const found of [
    ...parsed.diagnostics,
    ...validate(parsed.doc, song.rhythms),
  ]) {
    diagnostics.push({ ...found, line: body[found.line - 1]?.line ?? 1 });
  }

  for (const entry of parts) {
    if (song.parts.length >= MAX_PARTS) {
      warn(entry.line, `At most ${MAX_PARTS} parts`);
      break;
    }
    const taken = new Set(song.parts.map((part) => part.id));
    song.parts.push(readPart(entry, song.tuning, taken, diagnostics));
  }
  return {
    song,
    diagnostics: diagnostics.sort((a, b) => a.line - b.line || a.col - b.col),
  };
}

function readField(
  song: SongText,
  field: string,
  argument: string | undefined,
  value: string,
  warn: (message: string) => void,
): void {
  if (value === "") {
    return;
  }
  switch (field) {
    case "title":
    case "artist":
    case "key":
      song[field] = value;
      break;
    case "notes":
      song.notes = [song.notes, value].filter(Boolean).join("\n");
      break;
    case "capo": {
      const capo = Number(/^\d+/.exec(value)?.[0] ?? NaN);
      if (capo <= MAX_CAPO) {
        song.capo = capo;
      } else {
        warn(`Capo must be 0–${MAX_CAPO}: ${value}`);
      }
      break;
    }
    case "tempo": {
      const tempo = Math.round(Number(/^[\d.]+/.exec(value)?.[0] ?? NaN));
      if (isTempo(tempo)) {
        song.tempo = tempo;
      } else {
        warn(`Tempo must be ${MIN_TEMPO}–${MAX_TEMPO}: ${value}`);
      }
      break;
    }
    case "tuning": {
      const id = value.toLowerCase().replace(/\s+/g, "-");
      if (isSongTuningId(id)) {
        song.tuning = id;
      } else {
        warn(`Unknown tuning: ${value}`);
      }
      break;
    }
    case "rhythm": {
      const draft = parseRhythm(value);
      const taken = new Set(song.rhythms.map((rhythm) => rhythm.key));
      const free = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").find(
        (letter) => !taken.has(letter),
      );
      const rhythm = draft && {
        ...draft,
        key: argument?.toUpperCase() ?? free ?? "",
      };
      if (!isRhythm(rhythm)) {
        warn(`Not a rhythm: ${value}`);
      } else if (taken.has(rhythm.key)) {
        warn(`Rhythm ${rhythm.key} is already there`);
      } else {
        song.rhythms.push(rhythm);
      }
      break;
    }
    case "shape": {
      const chord = argument ? chordKey(argument) : null;
      const shape = parseShape(value);
      if (chord && shape) {
        song.voicings[chord] = shape;
      } else {
        warn(`Not a shape: ${argument ?? ""} ${value}`.trim());
      }
      break;
    }
  }
}

function readRecording(
  body: readonly FileLine[],
  startLine: number,
  warn: (line: number, message: string) => void,
): SongRecording | null {
  const recording: SongRecording = {
    transcriptionId: null,
    youtubeId: null,
    barStarts: [],
  };
  for (const { text, line } of body) {
    const [, name = "", value = ""] = FIELD_RE.exec(text) ?? [];
    if (name.toLowerCase() === "youtube") {
      recording.youtubeId = YOUTUBE_RE.exec(value)?.[1] ?? null;
      if (!recording.youtubeId) {
        warn(line, `Not a YouTube video: ${value}`);
      }
    } else if (name.toLowerCase() === "transcription") {
      recording.transcriptionId = value || null;
    } else {
      for (const word of text.split(/[\s,;]+/).filter(Boolean)) {
        const sec = Number(word);
        if (Number.isFinite(sec)) {
          recording.barStarts.push(sec);
        } else {
          warn(line, `Not a time in seconds: ${word}`);
        }
      }
    }
  }
  if (!isSongRecording(recording)) {
    warn(startLine, "Bar times must be seconds that grow");
    return null;
  }
  return recording;
}

function readPart(
  { id, line: startLine, body }: { id: string; line: number; body: FileLine[] },
  tuning: SongTuningId,
  taken: ReadonlySet<string>,
  diagnostics: Diagnostic[],
): SongPart {
  const warn = (line: number, message: string) =>
    diagnostics.push({ line, col: 1, severity: "warning", message });
  const fields = new Map<string, FileLine>();
  let at = 0;
  for (; at < body.length; at++) {
    const { text, line } = body[at] as FileLine;
    const [, name = "", value = ""] = FIELD_RE.exec(text) ?? [];
    if (!name) {
      if (text.trim() !== "") {
        break;
      }
      // One blank line ends the fields.
      if (fields.size > 0) {
        at++;
        break;
      }
      continue;
    }
    const field = FIELDS[name.toLowerCase()];
    if (field) {
      fields.set(field, { text: value, line });
    } else {
      warn(line, `Unknown field: ${name}`);
    }
  }
  const field = (name: string) => fields.get(name)?.text;
  const number = (name: string, fallback: number, min: number, max: number) => {
    const entry = fields.get(name);
    const value = Number(entry?.text.replace(",", ".") ?? fallback);
    if (value >= min && value <= max) {
      return value;
    }
    warn(entry?.line ?? startLine, `${name} must be ${min}–${max}`);
    return fallback;
  };

  const instrument =
    PART_INSTRUMENTS.find(
      (known) => known === field("instrument")?.toLowerCase(),
    ) ??
    INSTRUMENT_WORDS.find(([words]) =>
      words.test(field("instrument") ?? `${id} ${field("name") ?? ""}`),
    )?.[1] ??
    "other";
  const defaults = PART_DEFAULTS[instrument];
  let strings: number[] = [...defaultStrings(instrument, tuning)];
  const written = fields.get("strings");
  const known = field("tuning")?.toLowerCase();
  if (isSongTuningId(known)) {
    strings = [...GUITAR_TUNINGS[known]];
  }
  if (written) {
    const midis = written.text
      .split(/[\s,]+/)
      .filter((word) => word && !/^(none|нет)$/i.test(word))
      .map(parsePitch);
    if (midis.every((midi) => midi !== null)) {
      strings = midis;
    } else {
      warn(written.line, `Strings must look like e2 a2 d3: ${written.text}`);
    }
  }

  const base =
    id
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 28) || instrument;
  let unique = base;
  for (let n = 2; taken.has(unique); n++) {
    unique = `${base}-${n}`;
  }
  const source = body.slice(at);
  const part: SongPart = {
    id: unique,
    name: field("name")?.slice(0, 60) || defaults.name,
    instrument,
    program: Math.round(number("program", defaults.program, 0, 127)),
    strings,
    capo: Math.round(number("capo", 0, 0, MAX_CAPO)),
    volume: number("volume", DEFAULT_VOLUME, 0, 1),
    pan: number("pan", 0, -1, 1),
    preset: field("preset") || null,
    source: source.map(({ text }) => text).join("\n"),
  };
  if (!isSongPart(part)) {
    warn(startLine, `Part ${unique} has a field out of range`);
  }
  for (const found of parsePart(part).diagnostics) {
    diagnostics.push({
      ...found,
      line: source[found.line - 1]?.line ?? startLine,
    });
  }
  return part;
}
