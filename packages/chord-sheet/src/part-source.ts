import { parseAlphaTex } from "./alphatex";
import { type PartNotation, partNotation, type SongPart } from "./part";
import { drumName, pitchName } from "./pitch";
import {
  barQuarters,
  type NoteEffects,
  type TabBar,
  type TabBeat,
  type TabBlock,
  type TabNote,
} from "./tab";
import type { Diagnostic } from "./types";

/** Reads a part in its own notation. Diagnostics point at the lines of its source. */
export function parsePart(
  part: Pick<SongPart, "instrument" | "strings" | "source">,
): { block: TabBlock; diagnostics: Diagnostic[] } {
  return parseAlphaTex(part.source.split("\n"), 1, {
    notation: partNotation(part),
    strings: part.strings.length,
    timeChanges: true,
  });
}

const quoted = (text: string) =>
  `"${text.replaceAll('"', "'").replace(/\s+/g, " ")}"`;

function noteEffects({ hammer, slide, bend, vibrato }: NoteEffects): string[] {
  return [
    hammer ? "h" : "",
    slide ? "sl" : "",
    bend ? `b (${bend.join(" ")})` : "",
    vibrato ? "v" : "",
  ].filter(Boolean);
}

function beatEffects(beat: TabBeat): string[] {
  return [
    beat.dotted ? "d" : "",
    beat.tuplet ? `tu ${beat.tuplet}` : "",
    beat.palmMute ? "pm" : "",
    beat.letRing ? "lr" : "",
    beat.text === null ? "" : `txt ${quoted(beat.text)}`,
  ].filter(Boolean);
}

/** Rests that fill `quarters`: an empty bar at the end would be lost on reading. */
function restText(quarters: number): string {
  const words: string[] = [];
  let left = quarters;
  for (const duration of [1, 2, 4, 8, 16, 32]) {
    for (const dotted of [true, false]) {
      const length = (4 / duration) * (dotted ? 1.5 : 1);
      while (length <= left) {
        words.push(`r.${duration}${dotted ? "{d}" : ""}`);
        left -= length;
      }
    }
  }
  return words.join(" ");
}

const group = (effects: string[]) =>
  effects.length > 0 ? `{${effects.join(" ")}}` : "";

/** The duration most beats of the bar share: it is written once, before them. */
function commonDuration(bar: TabBar): number | null {
  const counts = new Map<number, number>();
  for (const { duration } of bar.beats) {
    counts.set(duration, (counts.get(duration) ?? 0) + 1);
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  return best && best[1] > 1 ? best[0] : null;
}

function serializeLyrics(block: TabBlock): string | null {
  const syllables = block.bars
    .flatMap((bar) => bar.beats)
    .filter((beat) => beat.notes.some((note) => !note.tie))
    .map((beat) => beat.syllable ?? "_");
  while (syllables.at(-1) === "_") {
    syllables.pop();
  }
  if (syllables.length === 0) {
    return null;
  }
  const words = syllables
    .map((text) => (text.endsWith("-") ? text : `${text} `))
    .join("");
  return `\\lyrics ${quoted(words.trim())}`;
}

/**
 * The source of a part: one bar a line, so line N is bar N, and each line can be moved or copied
 * on its own. The inverse of `parsePart`, but a tie with nothing before it to hold becomes a
 * note and an empty bar is filled with rests.
 */
export function serializePart(block: TabBlock, notation: PartNotation): string {
  const lastFret = new Map<number, TabNote["fret"]>();
  let lastNotes: readonly TabNote[] = [];
  let time = block.time;

  const noteText = (note: TabNote): string => {
    if (notation === "drums") {
      return drumName(note.pitch ?? 0);
    }
    if (notation === "pitches") {
      return `${note.tie ? "-" : ""}${pitchName(note.pitch ?? 0)}`;
    }
    const tied = note.tie && lastFret.get(note.string) === note.fret;
    lastFret.set(note.string, note.fret);
    return `${tied ? "-" : note.fret}.${note.string}`;
  };

  const holdsLast = (notes: readonly TabNote[]) =>
    notation === "pitches" &&
    notes.length === lastNotes.length &&
    notes.every(
      (note, i) =>
        note.tie &&
        note.pitch === lastNotes[i]?.pitch &&
        noteEffects(note.effects).length === 0,
    );

  const beatText = (beat: TabBeat, common: number | null): string => {
    const duration = beat.duration === common ? "" : `.${beat.duration}`;
    const { notes } = beat;
    const [first] = notes;
    let text: string;
    if (!first) {
      text = `r${duration}${group(beatEffects(beat))}`;
    } else if (holdsLast(notes)) {
      text = `-${duration}${group(beatEffects(beat))}`;
    } else if (notes.length === 1) {
      text = `${noteText(first)}${duration}${group([
        ...noteEffects(first.effects),
        ...beatEffects(beat),
      ])}`;
    } else {
      const inside = notes.map(
        (note) => noteText(note) + group(noteEffects(note.effects)),
      );
      text = `(${inside.join(" ")})${duration}${group(beatEffects(beat))}`;
    }
    lastNotes = notes;
    return text;
  };

  const barText = (bar: TabBar): string => {
    const words: string[] = [];
    const barTime = bar.time ?? block.time;
    if (barTime.join() !== time.join()) {
      if (bar === block.bars[0] && block.time.join() === "4,4") {
        words.push("\\ts 4 4");
      }
      words.push(`\\ts ${barTime.join(" ")}`);
      time = barTime;
    }
    if (bar.repeatOpen) {
      words.push("\\ro");
    }
    if (bar.repeatClose !== null) {
      words.push(`\\rc ${bar.repeatClose}`);
    }
    const common = commonDuration(bar);
    if (common !== null) {
      words.push(`:${common}`);
    }
    if (bar.beats.length === 0) {
      words.push(restText(barQuarters(barTime)));
    }
    for (const beat of bar.beats) {
      words.push(beatText(beat, common));
    }
    return [...words, "|"].join(" ");
  };

  const meta = [
    block.tempo === null ? null : `\\tempo ${block.tempo}`,
    block.time.join() === "4,4" ? null : `\\ts ${block.time.join(" ")}`,
    serializeLyrics(block),
  ].filter((text) => text !== null);
  // On the first bar's line, to keep line N at bar N.
  const lines = block.bars.map(barText);
  return (
    [...meta, lines[0] ?? ""].join(" ").trim() +
    (lines.length > 1 ? `\n${lines.slice(1).join("\n")}` : "")
  );
}

export type PartBeat = {
  beat: TabBeat;
  /** Start and length in bars of the song: a bar of the part fills one, whatever its time. */
  start: number;
  length: number;
};

/** Every beat of a part, repeats unrolled, on the scale of the song's timeline. */
export function partBeats(block: TabBlock): PartBeat[] {
  return block.playOrder.flatMap((index, place) => {
    const bar = block.bars[index];
    const quarters = barQuarters(bar?.time ?? block.time);
    let at = 0;
    return (bar?.beats ?? []).map((beat) => {
      const start = place + at / quarters;
      at += beat.quarters;
      return { beat, start, length: beat.quarters / quarters };
    });
  });
}
