import { BASS_STRINGS, MAX_PARTS, type SongPart } from "../part";
import { serializePart } from "../part-source";
import type { DraftNote, DraftTrack } from "../score-draft";
import type { TabBlock, TabNote } from "../tab";
import { GUITAR_TUNINGS, type SongTuningId } from "../tuning";
import { fretGrabs, type Grab } from "./fretting";
import type { Grid } from "./grid";
import { type BarHits, type Hit, hitsOfBars, TICKS } from "./quantise";
import { writeVoice } from "./voice";

const EIGHTH = TICKS / 2;
/** General MIDI toms and cymbals to the ones with a name in the source. */
const DRUM_ALIASES: Record<number, number> = {
  35: 36,
  40: 38,
  41: 43,
  44: 42,
  45: 47,
  48: 50,
  52: 49,
  55: 49,
  57: 49,
  53: 51,
  59: 51,
};
const NAMES: Record<SongPart["instrument"], string> = {
  guitar: "Гитара",
  bass: "Бас",
  drums: "Ударные",
  piano: "Клавиши",
  vocals: "Голос",
  other: "Ещё",
};
const MIX: Record<SongPart["instrument"], { volume: number; pan: number }> = {
  guitar: { volume: 0.8, pan: -0.2 },
  bass: { volume: 0.8, pan: 0 },
  drums: { volume: 0.75, pan: 0 },
  piano: { volume: 0.7, pan: 0.25 },
  vocals: { volume: 0.8, pan: 0 },
  other: { volume: 0.6, pan: 0.3 },
};

const loudest = (hit: Hit) =>
  hit.notes.reduce((best, note) =>
    note.velocity > best.velocity ? note : best,
  );
const lowest = (hit: Hit) =>
  hit.notes.reduce((best, note) => (note.pitch < best.pitch ? note : best));

function mapHits(bars: readonly BarHits[], change: (hit: Hit) => Hit | null) {
  return bars.map((bar) => ({
    ...bar,
    hits: bar.hits.map(change).filter((hit) => hit !== null),
  }));
}

/** A voice jumps an octave for a moment only by mistake of the ear. */
function withoutOctaveSlips(notes: readonly DraftNote[]): DraftNote[] {
  return notes.map((note, i) => {
    const around = [notes[i - 2], notes[i - 1], notes[i + 1], notes[i + 2]]
      .filter((other) => other !== undefined)
      .filter((other) => Math.abs(other.startBeat - note.startBeat) < 4)
      .map((other) => other.pitch)
      .sort((a, b) => a - b);
    const middle = around[Math.floor(around.length / 2)];
    if (around.length < 3 || middle === undefined) {
      return note;
    }
    const off = note.pitch - middle;
    const shift = Math.abs(off) >= 9 ? Math.round(off / 12) * 12 : 0;
    return shift === 0 ? note : { ...note, pitch: note.pitch - shift };
  });
}

/** Notes shorter than a sixteenth of silence between two of the same pitch are one note. */
function joinRepeats(notes: readonly DraftNote[]): DraftNote[] {
  const result: DraftNote[] = [];
  for (const note of notes) {
    const last = result.at(-1);
    if (
      last &&
      last.pitch === note.pitch &&
      note.startBeat - last.endBeat < 0.01 &&
      note.endBeat - note.startBeat <= 0.26
    ) {
      result[result.length - 1] = {
        ...last,
        end: note.end,
        endBeat: note.endBeat,
      };
    } else {
      result.push(note);
    }
  }
  return result;
}

const pitched = ({ pitch }: { pitch: number }): TabNote => ({
  string: 0,
  fret: 0,
  tie: false,
  effects: {},
  pitch,
});

/** Notes moved by octaves onto the instrument; one that lands on another is dropped. */
function inRange(hit: Hit, low: number, high: number, most: number): Hit {
  const notes: Hit["notes"] = [];
  for (const note of [...hit.notes].sort((a, b) => a.pitch - b.pitch)) {
    let { pitch } = note;
    while (pitch < low) {
      pitch += 12;
    }
    while (pitch > high) {
      pitch -= 12;
    }
    if (!notes.some((other) => other.pitch === pitch)) {
      notes.push({ ...note, pitch });
    }
  }
  const root = lowest({ ...hit, notes });
  while (notes.length > most) {
    const quietest = notes
      .filter((note) => note !== root)
      .reduce((best, note) => (note.velocity < best.velocity ? note : best));
    notes.splice(notes.indexOf(quietest), 1);
  }
  return { ...hit, notes };
}

function grabsOf(bars: readonly BarHits[]): Grab[] {
  let last = 0;
  return bars.flatMap((bar) =>
    bar.hits.map((hit) => {
      const at = bar.start + hit.at;
      const gap = (at - last) / TICKS;
      last = at;
      return {
        pitches: hit.notes.map((note) => note.pitch),
        weights: hit.notes.map((note) => note.velocity),
        gap,
      };
    }),
  );
}

/** Hits of a guitar or a bass as the strings can play them, and how hard that is. */
export function onStrings(
  bars: readonly BarHits[],
  strings: readonly number[],
  capo: number,
): { bars: BarHits[]; places: Map<Hit, (TabNote | null)[]>; cost: number } {
  const low = Math.min(...strings) + capo;
  const high = Math.max(...strings) + 19;
  const fitted = mapHits(bars, (hit) =>
    inRange(hit, low, high, strings.length),
  );
  const { notes, cost } = fretGrabs(grabsOf(fitted), strings, capo);
  const places = new Map<Hit, (TabNote | null)[]>();
  fitted
    .flatMap((bar) => bar.hits)
    .forEach((hit, i) => {
      // Thickest string first, as a chord is read.
      places.set(hit, notes[i] ?? []);
    });
  return { bars: fitted, places, cost };
}

function writeStrings(
  grid: Grid,
  bars: readonly BarHits[],
  strings: readonly number[],
  capo: number,
): TabBlock {
  const fretted = onStrings(bars, strings, capo);
  return writeVoice(grid, fretted.bars, {
    shortestRest: TICKS,
    write: (hit) => fretted.places.get(hit) ?? [],
  });
}

function writeDrums(grid: Grid, notes: readonly DraftNote[]): TabBlock {
  const named = notes.map((note) => ({
    ...note,
    pitch: DRUM_ALIASES[note.pitch] ?? note.pitch,
  }));
  const bars = mapHits(hitsOfBars(named, grid), (hit) => {
    const has = (pitch: number) => hit.notes.some((n) => n.pitch === pitch);
    // A snare is often heard with a tom inside of it, an open hat with a closed one.
    const kept = hit.notes.filter(
      ({ pitch }) =>
        !(pitch === 47 && has(38)) && !(pitch === 42 && (has(46) || has(51))),
    );
    return { ...hit, notes: kept.sort((a, b) => a.pitch - b.pitch) };
  });
  return writeVoice(grid, bars, {
    shortestRest: 0,
    short: true,
    write: (hit) => hit.notes.map(pitched),
  });
}

/** Tuning of the bass by its lowest notes: some have a fifth string or a low D. */
function bassStrings(notes: readonly DraftNote[]): number[] {
  const deep = lowestPitch(notes);
  if (deep >= 28) {
    return [...BASS_STRINGS];
  }
  if (deep === 27) {
    return BASS_STRINGS.map((open) => open - 1);
  }
  return deep === 26 ? [26, 33, 38, 43] : [23, ...BASS_STRINGS];
}

/** The lowest pitch heard often enough to be real. */
export function lowestPitch(notes: readonly DraftNote[]): number {
  const enough = Math.max(3, notes.length * 0.01);
  const counts = new Map<number, number>();
  for (const { pitch } of notes) {
    counts.set(pitch, (counts.get(pitch) ?? 0) + 1);
  }
  let sum = 0;
  for (const [pitch, count] of [...counts].sort((a, b) => a[0] - b[0])) {
    sum += count;
    if (sum >= enough) {
      return pitch;
    }
  }
  return Infinity;
}

function partId(id: string, taken: ReadonlySet<string>): string {
  const base =
    id
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 28) || "part";
  let result = base;
  for (let n = 2; taken.has(result); n++) {
    result = `${base}-${n}`;
  }
  return result;
}

/** The parts of a draft on the bars of the song. */
export function partsOfTracks(
  grid: Grid,
  tracks: readonly DraftTrack[],
  { tuning, capo }: { tuning: SongTuningId; capo: number },
): SongPart[] {
  const taken = new Set<string>();
  return [...tracks]
    .filter((track) => track.notes.length > 0)
    .sort((a, b) => b.notes.length - a.notes.length)
    .slice(0, MAX_PARTS)
    .sort((a, b) => tracks.indexOf(a) - tracks.indexOf(b))
    .map((track) => {
      const { instrument, notes } = track;
      const strings =
        instrument === "guitar"
          ? [...GUITAR_TUNINGS[tuning]]
          : instrument === "bass"
            ? bassStrings(notes)
            : [];
      const partCapo = instrument === "guitar" ? capo : 0;
      let block: TabBlock;
      if (instrument === "drums") {
        block = writeDrums(grid, notes);
      } else if (instrument === "guitar") {
        block = writeStrings(grid, hitsOfBars(notes, grid), strings, partCapo);
      } else if (instrument === "bass") {
        const line = mapHits(hitsOfBars(notes, grid), (hit) => ({
          ...hit,
          notes: [lowest(hit)],
        }));
        block = writeStrings(grid, line, strings, 0);
      } else if (instrument === "vocals") {
        const line = mapHits(
          hitsOfBars(joinRepeats(withoutOctaveSlips(notes)), grid),
          (hit) => ({ ...hit, notes: [loudest(hit)] }),
        );
        block = writeVoice(grid, line, {
          shortestRest: EIGHTH,
          write: (hit) => hit.notes.map(pitched),
        });
      } else {
        const chords = mapHits(hitsOfBars(notes, grid), (hit) => ({
          ...hit,
          notes: [...hit.notes].sort((a, b) => a.pitch - b.pitch),
        }));
        block = writeVoice(grid, chords, {
          shortestRest: EIGHTH,
          hold: true,
          write: (hit) => hit.notes.map(pitched),
        });
      }
      const id = partId(track.id || instrument, taken);
      taken.add(id);
      return {
        id,
        name: track.name.trim().slice(0, 60) || NAMES[instrument],
        instrument,
        program: Math.min(127, Math.max(0, track.program)),
        strings,
        capo: partCapo,
        ...MIX[instrument],
        preset: null,
        source: serializePart(
          block,
          instrument === "drums"
            ? "drums"
            : strings.length > 0
              ? "frets"
              : "pitches",
        ),
      };
    });
}
