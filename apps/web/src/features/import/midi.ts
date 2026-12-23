import type {
  DraftLyricLine,
  DraftNote,
  DraftTrack,
  PartInstrument,
  ScoreDraft,
} from "@chordtune/chord-sheet";

import { keyOf } from "./key";

type RawNote = { start: number; end: number; pitch: number; velocity: number };
type RawTrack = {
  name: string;
  program: number;
  channel: number;
  notes: RawNote[];
};
type Raw = {
  /** Ticks of a quarter note. */
  division: number;
  tempos: { tick: number; bpm: number }[];
  times: { tick: number; time: [number, number] }[];
  lyrics: { tick: number; text: string }[];
  markers: { tick: number; text: string }[];
  title: string | null;
  tracks: RawTrack[];
};

const DRUM_CHANNEL = 9;
const MIN_NOTES = 4;
/** Notes stand on 32nds or triplets of a sixteenth: the finest steps a part can write. */
const STEPS = [1 / 8, 1 / 6];

const NAMES: Record<PartInstrument, string> = {
  guitar: "Гитара",
  bass: "Бас",
  drums: "Барабаны",
  piano: "Клавиши",
  vocals: "Вокал",
  other: "Инструмент",
};

/** Text in MIDI has no declared encoding: UTF-8 if it is valid, else the usual Cyrillic one. */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1251").decode(bytes);
  }
}

/** Reads the events of a Standard MIDI File. Throws when it is not one. */
function readMidi(bytes: Uint8Array): Raw {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) =>
    String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 14 || tag(0) !== "MThd") {
    throw new Error("Not a MIDI file");
  }
  const division = view.getUint16(12);
  if (division === 0 || division & 0x8000) {
    throw new Error("MIDI with SMPTE time has no bars");
  }
  const raw: Raw = {
    division,
    tempos: [],
    times: [],
    lyrics: [],
    markers: [],
    title: null,
    tracks: [],
  };
  let at = 8 + view.getUint32(4);
  while (at + 8 <= bytes.length) {
    const end = Math.min(bytes.length, at + 8 + view.getUint32(at + 4));
    if (tag(at) === "MTrk") {
      readTrack(bytes.subarray(at + 8, end), raw);
    }
    at = end;
  }
  return raw;
}

function readTrack(data: Uint8Array, raw: Raw) {
  let at = 0;
  let tick = 0;
  let status = 0;
  let name = "";
  const programs = new Map<number, number>();
  const tracks = new Map<string, RawTrack>();
  const held = new Map<number, { note: RawNote; track: RawTrack }>();
  const byte = () => data[at++] ?? 0;
  const varint = () => {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const next = byte();
      value = (value << 7) | (next & 0x7f);
      if (!(next & 0x80)) {
        break;
      }
    }
    return value;
  };
  const release = (key: number) => {
    const open = held.get(key);
    if (open) {
      open.note.end = tick;
      held.delete(key);
    }
  };

  while (at < data.length) {
    tick += varint();
    if ((data[at] ?? 0) & 0x80) {
      status = byte();
    }
    if (status === 0xff) {
      const type = byte();
      const length = varint();
      const body = data.subarray(at, at + length);
      at += length;
      if (type === 0x2f) {
        break;
      }
      if (type === 0x51 && length === 3) {
        const micros =
          ((body[0] ?? 0) << 16) | ((body[1] ?? 0) << 8) | (body[2] ?? 0);
        if (micros > 0) {
          raw.tempos.push({ tick, bpm: 60_000_000 / micros });
        }
      } else if (type === 0x58 && length >= 2 && body[0]) {
        raw.times.push({ tick, time: [body[0], 2 ** (body[1] ?? 2)] });
      } else if (
        type === 0x03 ||
        type === 0x05 ||
        type === 0x06 ||
        type === 1
      ) {
        const text = decodeText(body);
        if (type === 0x03) {
          name = text.trim();
          if (raw.title === null && raw.tracks.length === 0) {
            raw.title = name;
          }
        } else if (type === 0x05) {
          raw.lyrics.push({ tick, text });
        } else if (type === 0x06 && text.trim()) {
          raw.markers.push({ tick, text: text.trim() });
        }
      }
      continue;
    }
    if (status === 0xf0 || status === 0xf7) {
      at += varint();
      continue;
    }
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    if (kind < 0x80) {
      break;
    }
    const first = byte();
    if (kind === 0xc0) {
      programs.set(channel, first);
      continue;
    }
    if (kind === 0xd0) {
      continue;
    }
    const second = byte();
    const key = channel * 128 + first;
    if (kind === 0x90 && second > 0) {
      release(key);
      const program = programs.get(channel) ?? 0;
      const id = `${channel}:${channel === DRUM_CHANNEL ? 0 : program}`;
      let track = tracks.get(id);
      if (!track) {
        track = { name: "", program, channel, notes: [] };
        tracks.set(id, track);
      }
      const note = {
        start: tick,
        end: tick,
        pitch: first,
        velocity: second / 127,
      };
      track.notes.push(note);
      held.set(key, { note, track });
    } else if (kind === 0x80 || kind === 0x90) {
      release(key);
    }
  }
  for (const key of held.keys()) {
    release(key);
  }
  for (const track of tracks.values()) {
    raw.tracks.push({ ...track, name });
  }
}

function instrumentOf({ channel, program, name }: RawTrack): PartInstrument {
  if (channel === DRUM_CHANNEL) {
    return "drums";
  }
  if (/voc|voice|vox|sing|melody|вокал|голос|мелоди/i.test(name)) {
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

/** The file was read, but nobody plays anything in it. */
export class NoNotes extends Error {}

/** A Standard MIDI File as the draft of a song. Its bars are exact. */
export function midiDraft(bytes: Uint8Array): {
  draft: ScoreDraft;
  /** Quarter notes a minute, bar by bar. */
  tempos: number[];
} {
  const raw = readMidi(bytes);
  const { division } = raw;
  const tracks = raw.tracks.filter((track) => track.notes.length >= MIN_NOTES);
  const length = Math.max(
    0,
    ...tracks.flatMap((track) => track.notes.map((note) => note.end)),
  );
  if (length === 0) {
    throw new NoNotes();
  }

  const changes = [...raw.tempos].sort((a, b) => a.tick - b.tick);
  const secAt = (tick: number) => {
    let sec = 0;
    let from = 0;
    let bpm = 120;
    for (const change of changes) {
      if (change.tick >= tick) {
        break;
      }
      sec += (((change.tick - from) / division) * 60) / bpm;
      from = change.tick;
      ({ bpm } = change);
    }
    return sec + (((tick - from) / division) * 60) / bpm;
  };

  // Bars from the time signatures; a change always starts a bar.
  const times = [...raw.times].sort((a, b) => a.tick - b.tick);
  if ((times[0]?.tick ?? 1) > 0) {
    times.unshift({ tick: 0, time: [4, 4] });
  }
  const beatTicks: number[] = [];
  const downbeats: number[] = [];
  const spans = new Map<string, number>();
  times.forEach(({ tick, time: [count, unit] }, i) => {
    const until = Math.min(length, times[i + 1]?.tick ?? length);
    const beat = (division * 4) / (unit >= 8 ? 8 : 4);
    const beats = Math.max(1, Math.round((division * 4 * count) / unit / beat));
    spans.set(
      `${count}/${unit}`,
      (spans.get(`${count}/${unit}`) ?? 0) + Math.max(0, until - tick),
    );
    for (let bar = tick; bar < until - 1; bar += beats * beat) {
      downbeats.push(beatTicks.length);
      for (
        let n = 0;
        n < beats &&
        (n === 0 || bar + n * beat < (times[i + 1]?.tick ?? Infinity));
        n++
      ) {
        beatTicks.push(bar + n * beat);
      }
    }
  });
  const lastBeat = beatTicks.at(-1) ?? 0;
  const before = beatTicks.at(-2) ?? lastBeat - division;
  beatTicks.push(lastBeat + (lastBeat - before || division));

  let near = 0;
  const beatAt = (tick: number) => {
    while (near > 0 && (beatTicks[near] ?? 0) > tick) {
      near--;
    }
    while (near + 2 < beatTicks.length && (beatTicks[near + 1] ?? 0) <= tick) {
      near++;
    }
    const from = beatTicks[near] ?? 0;
    const to = beatTicks[near + 1] ?? from + division;
    return near + (tick - from) / (to - from);
  };
  const onGrid = (beat: number) =>
    STEPS.map((step) => Math.round(beat / step) * step).reduce((best, place) =>
      Math.abs(place - beat) < Math.abs(best - beat) - 0.01 ? place : best,
    );

  const counts = new Map<PartInstrument, number>();
  const drafted = tracks.map((track): DraftTrack => {
    const instrument = instrumentOf(track);
    const count = (counts.get(instrument) ?? 0) + 1;
    counts.set(instrument, count);
    return {
      id: count === 1 ? instrument : `${instrument}-${count}`,
      name:
        track.name.slice(0, 60) ||
        (count === 1 ? NAMES[instrument] : `${NAMES[instrument]} ${count}`),
      instrument,
      program: track.program,
      notes: track.notes
        .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
        .map(({ start, end, pitch, velocity }): DraftNote => {
          const startBeat = onGrid(beatAt(start));
          return {
            start: secAt(start),
            end: secAt(Math.max(end, start + 1)),
            startBeat,
            endBeat: Math.max(startBeat + 1 / 8, onGrid(beatAt(end))),
            pitch,
            velocity,
          };
        }),
    };
  });

  const usual = [...spans].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "4/4";
  const timeSignature =
    usual === "3/4" ? "3/4" : /^(6|9|12)\/8$/.test(usual) ? "6/8" : "4/4";
  const duration = secAt(length);
  const quarterBpm = ((length / division) * 60) / duration;
  const markers = raw.markers.filter(({ tick }) => tick < length);
  const tempos = downbeats.map((beat, bar) => {
    const from = beatTicks[beat] ?? 0;
    const to = beatTicks[downbeats[bar + 1] ?? beatTicks.length - 1] ?? length;
    return (((to - from) / division) * 60) / (secAt(to) - secAt(from));
  });
  return {
    tempos,
    draft: {
      version: 1,
      title: raw.title,
      artist: null,
      duration,
      tempo: timeSignature === "6/8" ? quarterBpm * 2 : quarterBpm,
      timeSignature,
      key: keyOf(drafted),
      beats: beatTicks.map(secAt),
      downbeats,
      chords: [],
      sections: markers.map(({ tick, text }, i) => {
        const end = markers[i + 1]?.tick ?? length;
        return {
          label: text.slice(0, 60),
          start: secAt(tick),
          end: secAt(end),
          startBeat: beatAt(tick),
          endBeat: beatAt(end),
        };
      }),
      lyrics: lyricLines(raw, secAt),
      language: null,
      tracks: drafted,
      stems: {},
      warnings: [],
    },
  };
}

/** Karaoke syllables: a space starts a word, `/` and `\` or a pause start a line. */
function lyricLines(
  { lyrics, division }: Raw,
  secAt: (tick: number) => number,
): DraftLyricLine[] {
  const sung = [...lyrics].sort((a, b) => a.tick - b.tick);
  const lines: DraftLyricLine[] = [];
  let last = -Infinity;
  let open = false;
  sung.forEach(({ tick, text }, i) => {
    const next = sung[i + 1]?.tick ?? tick + division;
    const start = secAt(tick);
    const end = secAt(Math.min(next, tick + division * 2));
    const breaks = /^[/\\\r\n]/.test(text) || tick - last > division * 3;
    const clean = text.replace(/[/\\\r\n]/g, "");
    const syllable = clean.trim().replace(/-$/, "");
    if (breaks || lines.length === 0) {
      lines.push({ start, end, text: "", words: [] });
      open = false;
    }
    last = tick;
    const line = lines.at(-1);
    if (!line || !syllable) {
      open &&= !/\s/.test(clean);
      return;
    }
    const word = line.words.at(-1);
    if (word && open && !/^\s/.test(clean)) {
      word.text += syllable;
      word.end = end;
    } else {
      line.words.push({ text: syllable, start, end });
    }
    line.end = end;
    open = !/\s$/.test(clean);
  });
  return lines
    .filter((line) => line.words.length > 0)
    .map((line) => ({
      ...line,
      text: line.words.map((word) => word.text).join(" "),
    }));
}
