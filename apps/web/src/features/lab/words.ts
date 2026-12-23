import type { Sheet } from "@/features/player/sheet";

/** A word of the song with the time it is sung; times are bars. */
export type Word = {
  text: string;
  start: number;
  end: number;
  /** Line of the lyrics it belongs to. */
  row: number;
  /** The chord that lands on it, and how many letters into the word. */
  chord: { name: string; letter: number } | null;
};

const VOWELS = /[аеёиоуыэюяaeiouy]+/gi;

/** Sung length of a word in syllables, never nothing. */
export const weight = (word: string) =>
  Math.max(
    1,
    /[а-яё]/i.test(word)
      ? (word.match(/[аеёиоуыэюя]/gi)?.length ?? 0)
      : (word.match(VOWELS)?.length ?? 0),
  );

const PICKUP_BARS = 0.12;

/**
 * Lyrics know only the bar of a word. Inside it words take time by their syllables, and when the
 * voice is written out they start on its notes.
 */
export function songWords(sheet: Sheet, voice: readonly number[] = []): Word[] {
  const words: Word[] = [];
  let row = 0;
  for (const block of sheet.blocks) {
    for (const line of block.rows) {
      if (line.kind !== "bars") {
        continue;
      }
      const passes = Math.max(
        ...line.cells.map(({ spans }) => spans.length),
        1,
      );
      for (let pass = 0; pass < passes; pass++) {
        const before = words.length;
        let early = "";
        for (const cell of line.cells) {
          const span = cell.spans[pass];
          const text = cell.pieces.map((piece) => piece.text).join("");
          if (!span) {
            early += text;
            continue;
          }
          const places: { chord: string; at: number }[] = [];
          let at = 0;
          for (const piece of cell.pieces) {
            if (piece.chord) {
              places.push({ chord: piece.chord, at });
            }
            at += piece.text.length;
          }
          push(words, early, span.start, null, row);
          early = "";
          pushBar(words, text, places, span, row, voice);
        }
        if (words.length > before) {
          row++;
        }
      }
    }
  }
  return words;
}

/** Words before the first chord of a line: sung just before it. */
function push(
  words: Word[],
  text: string,
  until: number,
  chord: Word["chord"],
  row: number,
) {
  const list = text.split(/\s+/).filter(Boolean);
  const all = list.reduce((sum, word) => sum + weight(word), 0);
  let at = until - Math.min(0.75, all * PICKUP_BARS);
  const syllable = (until - at) / Math.max(1, all);
  for (const word of list) {
    const end = at + weight(word) * syllable;
    words.push({ text: word, start: at, end, row, chord });
    at = end;
  }
}

function pushBar(
  words: Word[],
  text: string,
  chords: readonly { chord: string; at: number }[],
  span: { start: number; end: number },
  row: number,
  voice: readonly number[],
) {
  const list = [...text.matchAll(/\S+/g)].map((match) => ({
    text: match[0],
    at: match.index,
  }));
  const all = list.reduce((sum, word) => sum + weight(word.text), 0);
  const sung = voice.filter(
    (start) => start >= span.start - 1e-6 && start < span.end - 1e-6,
  );
  const length = span.end - span.start;
  /** When the syllable number `index` starts. */
  const moment = (index: number) => {
    if (index >= all) {
      return span.end;
    }
    if (sung.length < 2) {
      // The last syllable is held a little.
      return span.start + (index / (all + 1)) * length;
    }
    const place = (index * sung.length) / all;
    return sung[Math.floor(place)] ?? span.end;
  };
  let syllable = 0;
  for (const word of list) {
    const start = moment(syllable);
    syllable += weight(word.text);
    const chord = chords.findLast(
      ({ at }) => at < word.at + word.text.length && at >= word.at - 1,
    );
    words.push({
      text: word.text,
      start,
      end: Math.max(start + 0.02, moment(syllable)),
      row,
      chord: chord
        ? { name: chord.chord, letter: Math.max(0, chord.at - word.at) }
        : null,
    });
  }
}
