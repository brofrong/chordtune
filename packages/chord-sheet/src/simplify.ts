import { withCapo } from "./capo";
import { chordTones, parseChord } from "./chord";
import { NOTE_NAMES } from "./chord-name";
import { commonStrum } from "./draft/rhythm-guess";
import { chordEase, easiestCapo } from "./ease";
import {
  addNote,
  chordsOfBar,
  emptyChroma,
  emptyHarmony,
  NO_CHORD,
} from "./harmony";
import type { SongPart } from "./part";
import { parsePart, partBeats } from "./part-source";
import { type Rhythm, type TimeSignature } from "./rhythm";
import { barQuarters, type TabBlock } from "./tab";
import { timeline } from "./timeline";
import { spellingOf } from "./transpose";
import { GUITAR_TUNINGS } from "./tuning";
import type { Item, Line, Section, SongDoc } from "./types";

export type SimplifyInput = {
  doc: SongDoc;
  rhythms: readonly Rhythm[];
  parts: readonly SongPart[];
  capo: number;
  tempo: number | null;
  /** Open strings the frets of the text are on, thickest first; standard when missing. */
  strings?: readonly number[];
};

export type SimplifiedSong = {
  doc: SongDoc;
  rhythms: Rhythm[];
  capo: number;
};

const DEFAULT_TEMPO = 100;
const BARS_A_LINE = 4;
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/** What a chord is made of, for choosing its plain form. */
type Plain = {
  root: number;
  third: "major" | "minor" | null;
  seventh: boolean;
};

function plainOf(raw: string): Plain | null {
  const chord = parseChord(raw);
  if (!chord) {
    return null;
  }
  const { root, intervals } = chordTones(chord);
  const has = (interval: number) => intervals.includes(interval);
  // `7#9` has both thirds and is major.
  const third = has(4) ? "major" : has(3) ? "minor" : null;
  return { root, third, seventh: third !== "minor" && has(10) };
}

/** The major scale (its tonic) that holds most of the chords, for chords without a third. */
function scaleOf(chords: ReadonlyMap<string, number>): number {
  const scores = emptyChroma().map((_, tonic) => {
    let score = 0;
    for (const [name, weight] of chords) {
      const plain = plainOf(name);
      if (!plain) {
        continue;
      }
      const tones = [plain.root, plain.root + 7];
      if (plain.third) {
        tones.push(plain.root + (plain.third === "minor" ? 3 : 4));
      }
      score +=
        weight *
        tones.filter((tone) => MAJOR.includes((tone - tonic + 24) % 12)).length;
    }
    return score;
  });
  return scores.indexOf(Math.max(...scores));
}

/**
 * `Am9/C` → `Am`, `Dsus4` → `D`, `E7#9` → `E7`. A chord without a third takes the one the song
 * plays on the same root, else the one of the scale.
 */
function simplifier(chords: ReadonlyMap<string, number>) {
  const spelling = spellingNames(chords);
  const scale = scaleOf(chords);
  const thirds = new Map<number, Plain["third"]>();
  for (const name of chords.keys()) {
    const plain = plainOf(name);
    if (plain?.third && !thirds.has(plain.root)) {
      thirds.set(plain.root, plain.third);
    }
  }
  return (raw: string): string => {
    const plain = plainOf(raw);
    if (!plain) {
      return raw;
    }
    const { root } = plain;
    const third =
      plain.third ??
      thirds.get(root) ??
      (!MAJOR.includes((root + 4 - scale + 24) % 12) &&
      MAJOR.includes((root + 3 - scale + 24) % 12)
        ? "minor"
        : "major");
    const suffix = third === "minor" ? "m" : plain.seventh ? "7" : "";
    return `${spelling[root] ?? ""}${suffix}`;
  };
}

/** Note names as the song writes them: `Hm` stays `Hm`, `Ab` stays `Ab`. */
function spellingNames(chords: ReadonlyMap<string, number>): string[] {
  const names: string[] = [...NOTE_NAMES];
  for (const raw of chords.keys()) {
    const chord = parseChord(raw);
    if (chord) {
      const written = raw.startsWith("H") ? `H${chord.root.slice(1)}` : null;
      names[chordTones(chord).root] = written ?? chord.root;
    }
  }
  return names;
}

/** The chord of each bar the notes of a tab outline, as written behind the capo. */
function chordsOfTab(
  block: TabBlock,
  strings: readonly number[],
): (string[] | null)[] {
  return chordsOfNotes(
    partBeats(block).flatMap(({ beat, start, length }) =>
      beat.notes.flatMap((note) =>
        note.fret === "x"
          ? []
          : [
              {
                pitch: (strings[strings.length - note.string] ?? 0) + note.fret,
                start,
                length,
                weight: 1,
              },
            ],
      ),
    ),
    block.playOrder.length,
  );
}

type Sound = { pitch: number; start: number; length: number; weight: number };

/** Chords of every bar, by its halves; the end of a long note counts where it sounds. */
function chordsOfNotes(sounds: readonly Sound[], bars: number) {
  const halves = Array.from({ length: bars * 2 }, emptyHarmony);
  for (const { pitch, start, length, weight } of sounds) {
    const end = (start + length) * 2;
    for (let at = start * 2; at < end - 1e-6;) {
      const half = Math.floor(at + 1e-6);
      const to = Math.min(end, half + 1);
      const harmony = halves[half];
      if (harmony) {
        addNote(harmony, pitch, (to - at) * weight);
      }
      at = to;
    }
  }
  return Array.from({ length: bars }, (_, bar) =>
    chordsOfBar(halves.slice(bar * 2, bar * 2 + 2), { sevenths: false }),
  );
}

/** Chords of every bar as the band plays them, sounding. */
function chordsOfParts(parts: readonly SongPart[]): {
  chords: (string[] | null)[];
  time: TimeSignature;
} {
  const sounds: Sound[] = [];
  let bars = 0;
  let time: TimeSignature = "4/4";
  for (const part of parts) {
    const { block } = parsePart(part);
    bars = Math.max(bars, block.playOrder.length);
    const written = block.time.join("/");
    if (written === "3/4" || written === "6/8") {
      time = written;
    }
    if (part.instrument === "drums" || part.instrument === "vocals") {
      continue;
    }
    const weight =
      part.instrument === "bass" ? 1.5 : part.instrument === "other" ? 0.5 : 1;
    for (const { beat, start, length } of partBeats(block)) {
      for (const note of beat.notes) {
        if (note.fret !== "x") {
          const open = part.strings[part.strings.length - note.string] ?? 0;
          sounds.push({
            pitch: note.pitch ?? open + note.fret + part.capo,
            start,
            length,
            weight,
          });
        }
      }
    }
  }
  return { chords: chordsOfNotes(sounds, bars), time };
}

/** Bars without a clear chord go on with the one before, the first ones with the one after. */
function filled(chords: readonly (string[] | null)[]): string[][] | null {
  let previous = chords.find((bar) => bar !== null)?.slice(0, 1);
  if (!previous) {
    return null;
  }
  const result: string[][] = [];
  for (const bar of chords) {
    result.push(bar ?? previous);
    previous = result.at(-1)?.slice(-1) ?? previous;
  }
  return result;
}

/** Lines of bars without words: `|${Am}|${G}|${F}|${Dm}|`. */
function chordLines(chords: readonly (readonly string[])[]): Line[] {
  const lines: Line[] = [];
  for (let i = 0; i < chords.length; i += BARS_A_LINE) {
    lines.push({
      type: "line",
      items: [
        { type: "bar" },
        ...chords
          .slice(i, i + BARS_A_LINE)
          .flatMap((bar): Item[] => [
            ...bar.flatMap((chord, at): Item[] => [
              ...(at > 0 ? [{ type: "text" as const, text: " " }] : []),
              { type: "chord", chord },
            ]),
            { type: "bar" },
          ]),
      ],
    });
  }
  return lines;
}

/** At most two chords in a bar: of more, each half keeps the one that takes most of it. */
function twoABar(names: readonly string[]): { index: number; name: string }[] {
  const halves = names.length < 2 ? 1 : 2;
  const kept: { index: number; name: string }[] = [];
  for (let half = 0; half < halves; half++) {
    const shares = new Map<string, { share: number; index: number }>();
    names.forEach((name, index) => {
      const [from, to] = [index / names.length, (index + 1) / names.length];
      const share =
        Math.min(to, (half + 1) / halves) - Math.max(from, half / halves);
      if (share > 1e-9) {
        const entry = shares.get(name) ?? { share: 0, index };
        entry.share += share;
        shares.set(name, entry);
      }
    });
    const [best] = [...shares].sort((a, b) => b[1].share - a[1].share);
    if (best && kept.at(-1)?.name !== best[0]) {
      kept.push({ index: best[1].index, name: best[0] });
    }
  }
  return kept;
}

const isChordItem = (item: Item): item is Extract<Item, { type: "chord" }> =>
  item.type === "chord";
const hasText = (items: readonly Item[]) =>
  items.some((item) => item.type === "text" && item.text.trim() !== "");

/** The items of a line with its bars simplified; every bar stays a bar. */
function simplifyLine(
  items: readonly Item[],
  simple: (raw: string) => string,
): Item[] {
  if (!items.some((item) => item.type === "bar")) {
    // Without bar lines every chord is a bar, the same one again too.
    return items.map((item) =>
      isChordItem(item) ? { ...item, chord: simple(item.chord) } : item,
    );
  }
  const repeats = items.some((item) => item.type === "repeat");
  const result: Item[] = [];
  let held: string | null = null;
  let group: Item[] = [];
  const flush = () => {
    const chords = group.filter(isChordItem);
    const kept = twoABar(chords.map((item) => simple(item.chord)));
    // A bar with words goes on with the chord before it, a bar without must name its own.
    const isHeld =
      !repeats && kept.length === 1 && kept[0]?.name === held && hasText(group);
    let index = 0;
    for (const item of group) {
      if (!isChordItem(item)) {
        result.push(item);
        continue;
      }
      const keep = kept.find((entry) => entry.index === index);
      if (keep && !isHeld) {
        result.push({ type: "chord", chord: keep.name });
      }
      index++;
    }
    held = kept.at(-1)?.name ?? held;
    group = [];
  };
  for (const item of items) {
    if (item.type === "bar") {
      flush();
      result.push(item);
    } else {
      group.push(item);
    }
  }
  flush();
  return result;
}

/**
 * The song for strumming: plain major, minor and seventh chords, two a bar at most, behind the
 * capo that makes them easiest, all with one common pattern. Riffs in the text become the chords
 * they outline; a song of parts alone gets the chords of its parts. Every bar stays where it was,
 * so the parts and the recording still play along.
 */
export function simplifySong({
  doc,
  rhythms,
  parts,
  capo,
  tempo,
  strings = GUITAR_TUNINGS.standard,
}: SimplifyInput): SimplifiedSong {
  const events = timeline(doc, rhythms);
  const band = chordsOfParts(
    events.length === 0 ||
      events.some((event) => event.kind === "chord" && !plainOf(event.chord))
      ? parts
      : [],
  );
  const byBand = (bar: number) => band.chords[bar]?.[0] ?? null;

  let song = doc;
  let from = capo;
  if (events.length === 0) {
    const chords = filled(band.chords);
    if (!chords) {
      return { doc, rhythms: [...rhythms], capo };
    }
    // What the parts play is what sounds, whatever the capo of the song was.
    from = 0;
    song = {
      ...doc,
      sections: [
        { label: null, rhythm: null, tempo: null, lines: chordLines(chords) },
        ...doc.sections.filter((section) =>
          section.lines.some(
            (line) => line.type !== "line" || hasText(line.items),
          ),
        ),
      ],
    };
  } else {
    song = withoutRiffs(song, strings);
    song = withBandChords(song, rhythms, byBand, capo);
  }

  const weights = new Map<string, number>();
  for (const event of timeline(song, rhythms)) {
    if (event.kind === "chord" && plainOf(event.chord)) {
      weights.set(event.chord, (weights.get(event.chord) ?? 0) + event.length);
    }
  }
  const simple = simplifier(weights);
  const used = usedTimes(song, rhythms, band.time);
  const patterns = used.map((time, i) =>
    commonStrum(
      time,
      tempo ?? DEFAULT_TEMPO,
      String.fromCharCode("A".charCodeAt(0) + i),
    ),
  );
  const patternOf = (key: string | null) => {
    const time = rhythms.find((rhythm) => rhythm.key === key)?.time;
    return patterns.find((pattern) => pattern.time === time)?.key ?? null;
  };
  // One pattern for the whole song needs no marks.
  const single = patterns.length < 2;
  song = {
    ...song,
    sections: song.sections.map((section): Section => ({
      ...section,
      rhythm: single ? null : patternOf(section.rhythm),
      lines: section.lines
        .filter((line) => line.type !== "tab")
        .map((line): Line =>
          line.type === "line"
            ? {
                type: "line",
                items: simplifyLine(
                  line.items.flatMap((item): Item[] => {
                    if (item.type !== "rhythm") {
                      return [item];
                    }
                    const key = single ? null : patternOf(item.key);
                    return key ? [{ type: "rhythm", key }] : [];
                  }),
                  simple,
                ),
              }
            : line,
        ),
    })),
  };

  const sounding = new Map<string, number>();
  for (const [name, weight] of weights) {
    const chord = shifted(simple(name), from);
    sounding.set(chord, (sounding.get(chord) ?? 0) + weight);
  }
  const best = sounding.size > 0 ? easiestCapo(sounding).capo : from;
  return {
    doc: respelled(withCapo(song, strings, from, best).doc),
    rhythms: patterns,
    capo: best,
  };
}

/** Times the bars of the song are in: almost always one. */
function usedTimes(
  doc: SongDoc,
  rhythms: readonly Rhythm[],
  fallback: TimeSignature,
): TimeSignature[] {
  const times = new Set<TimeSignature>();
  for (const event of timeline(doc, rhythms)) {
    const rhythm =
      event.kind === "chord" &&
      rhythms.find((candidate) => candidate.key === event.rhythm);
    if (rhythm) {
      times.add(rhythm.time);
    }
  }
  return times.size > 0 ? [...times] : [fallback];
}

function shifted(raw: string, semitones: number): string {
  const chord = parseChord(raw);
  if (!chord) {
    return raw;
  }
  const root = (chordTones(chord).root + semitones + 120) % 12;
  return `${NOTE_NAMES[root]}${chord.suffix}`;
}

/** Riffs that outline their chords become them; an unclear one stays to be read. */
function withoutRiffs(doc: SongDoc, strings: readonly number[]): SongDoc {
  let afterTab = false;
  const change = (line: Line): Line[] => {
    if (line.type === "tab") {
      return [line];
    }
    if (line.type === "line") {
      const wasAfterTab = afterTab;
      afterTab &&= !line.items.some(isChordItem);
      return [wasAfterTab ? { ...line, items: withoutLead(line.items) } : line];
    }
    const { block } = line;
    afterTab ||= block.playOrder.length > 0;
    const full = block.playOrder.every((index) => {
      const quarters = (block.bars[index]?.beats ?? []).reduce(
        (sum, beat) => sum + beat.quarters,
        0,
      );
      return Math.abs(quarters - barQuarters(block.time)) < 1e-6;
    });
    const outlined = chordsOfTab(block, strings);
    const clear = outlined.filter((chord) => chord !== null).length;
    const chords = filled(outlined);
    return chords && full && clear >= outlined.length / 2
      ? chordLines(chords)
      : [line];
  };
  return {
    ...doc,
    sections: doc.sections.map((section) => ({
      ...section,
      lines: section.lines.flatMap(change),
    })),
  };
}

/**
 * Bars of words before the first chord take no time after a tab, and would after a chord: their
 * bar lines go, so that the words join the first bar with a chord.
 */
function withoutLead(items: readonly Item[]): Item[] {
  const chord = items.findIndex(isChordItem);
  const lead = chord === -1 ? items : items.slice(0, chord);
  const words = lead.filter((item) => item.type !== "bar");
  return chord === -1
    ? words
    : lead.length === words.length
      ? [...items]
      : [{ type: "bar" }, ...words, ...items.slice(chord)];
}

/** Bars marked `N.C.` take the chord the band plays in them. */
function withBandChords(
  doc: SongDoc,
  rhythms: readonly Rhythm[],
  chordAt: (bar: number) => string | null,
  capo: number,
): SongDoc {
  const found = new Map<string, string>();
  for (const event of timeline(doc, rhythms)) {
    const chord =
      event.kind === "chord" && event.chord === NO_CHORD
        ? chordAt(event.bar)
        : null;
    if (event.kind === "chord" && chord) {
      const key = `${event.section}.${event.line}.${event.item}`;
      found.set(key, found.get(key) ?? shifted(chord, -capo));
    }
  }
  return {
    ...doc,
    sections: doc.sections.map((section, s) => ({
      ...section,
      lines: section.lines.map((line, l) =>
        line.type === "line"
          ? {
              ...line,
              items: line.items.map((item, i) =>
                item.type === "chord"
                  ? {
                      ...item,
                      chord: found.get(`${s}.${l}.${i}`) ?? item.chord,
                    }
                  : item,
              ),
            }
          : line,
      ),
    })),
  };
}

/** Names as guitarists read them (`Bb`, not `A#`), and `B7` for the hard `B` where it leads to E. */
function respelled(doc: SongDoc): SongDoc {
  const { germanH } = spellingOf(doc);
  const names = new Set<string>();
  const each = (change: (chord: string) => string): SongDoc => ({
    ...doc,
    sections: doc.sections.map((section) => ({
      ...section,
      lines: section.lines.map((line) =>
        line.type === "line"
          ? {
              ...line,
              items: line.items.map((item) =>
                isChordItem(item)
                  ? { ...item, chord: change(item.chord) }
                  : item,
              ),
            }
          : line,
      ),
    })),
  });
  each((chord) => {
    names.add(shifted(chord, 0));
    return chord;
  });
  const leads = names.has("Em") || names.has("E");
  return each((raw) => {
    if (!plainOf(raw)) {
      return raw;
    }
    let chord = shifted(raw, 0);
    if (chord === "B" && leads) {
      chord = "B7";
    } else if (chord.endsWith("7") && chordEase(chord) > 2) {
      // A seventh is there to make the shape easier or to sound; a barre does neither.
      chord = chord.slice(0, -1);
    }
    return germanH ? chord.replace(/^B(?!b)/, "H") : chord;
  });
}
