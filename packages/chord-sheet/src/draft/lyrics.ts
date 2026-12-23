import type { DraftNote, ScoreDraft } from "../score-draft";
import type { Grid } from "./grid";
import { syllables } from "./syllables";

/** A piece of text that a bar line or a chord may stand before. */
export type Sung = {
  text: string;
  /** Place in the song in bars, fractional. */
  at: number;
  /** The bar it is written in: a pickup is written in the bar it leads to. */
  bar: number;
  /** Written before the chord its bar starts with. */
  pickup: boolean;
  /** First of a word: a space goes before it. */
  word: boolean;
  /** First of a phrase as the singer breathes. */
  phrase: boolean;
};

/** A word this close before the bar line, in quarter notes, is sung on it. */
const ON_BAR = 0.3;
/** Inside of a word the ear is not to be trusted that far. */
const ON_BAR_INSIDE = 0.1;
/** The longest pickup, in quarter notes, that is written in the bar it leads to. */
const PICKUP = 1.6;
/** Characters that mean something in the song's text. */
const MARKUP_RE = /[|${}[\]@"]/g;

const LATIN = "aceopxykABCEHKMOPTXY";
const CYRILLIC = "асеорхукАВСЕНКМОРТХУ";
const LOOKALIKE_RE = new RegExp(`[${LATIN}]`, "g");
const CYRILLIC_RE = /[а-яё]/i;

/**
 * Old Russian texts are typed with Latin letters that look the same («пеpемен»): no search finds
 * them. In a line with such a word they become Cyrillic, also in a word of nothing else («y»).
 */
function unmixed(texts: readonly string[]): string[] {
  // A letter with no Cyrillic twin («VIPка») says that the word is Latin on purpose.
  const isTwins = (text: string) =>
    text.search(LOOKALIKE_RE) >= 0 &&
    !/[a-z]/i.test(text.replace(LOOKALIKE_RE, ""));
  const typedSo = texts.some((text) => isTwins(text) && CYRILLIC_RE.test(text));
  return texts.map((text) =>
    typedSo && isTwins(text)
      ? text.replace(
          LOOKALIKE_RE,
          (letter) => CYRILLIC[LATIN.indexOf(letter)] ?? letter,
        )
      : text,
  );
}

type Word = { text: string; start: number; end: number; phrase: boolean };

function wordsOf(draft: Pick<ScoreDraft, "lyrics">): Word[] {
  return draft.lyrics.flatMap((line) => {
    let { words } = line;
    if (words.length === 0) {
      const texts = line.text.split(/\s+/).filter(Boolean);
      const step = (line.end - line.start) / Math.max(1, texts.length);
      words = texts.map((text, i) => ({
        text,
        start: line.start + i * step,
        end: line.start + (i + 1) * step,
      }));
    }
    const texts = unmixed(words.map((word) => word.text));
    return words
      .map((word, i) => ({
        ...word,
        text: (texts[i] ?? word.text)
          .replace(MARKUP_RE, "")
          .replace(/\s+/g, " ")
          .trim(),
      }))
      .filter((word) => word.text !== "")
      .map((word, i) => ({ ...word, phrase: i === 0 }));
  });
}

/** When each syllable starts: on the notes of the voice if they match, else evenly. */
function syllableStarts(
  word: Word,
  count: number,
  voice: readonly DraftNote[],
): number[] {
  if (count === 1) {
    return [word.start];
  }
  const inside = voice.filter(
    (note) => note.start > word.start - 0.08 && note.start < word.end - 0.04,
  );
  if (inside.length === count) {
    return inside.map((note, i) => (i === 0 ? word.start : note.start));
  }
  const step = (word.end - word.start) / count;
  return Array.from({ length: count }, (_, i) => word.start + i * step);
}

/** The words of a draft as syllables with their place in the bars of the song. */
export function sungText(
  draft: Pick<ScoreDraft, "lyrics" | "tracks">,
  grid: Grid,
): Sung[] {
  const voice =
    draft.tracks.find((track) => track.instrument === "vocals")?.notes ?? [];
  const lastBar = grid.bars.length - 1;
  const quarters = grid.perBar * grid.beatQuarters;
  const pickup = PICKUP / quarters;
  const words = wordsOf(draft).sort((a, b) => a.start - b.start);
  const result: Sung[] = [];

  words.forEach((word, index) => {
    const start = grid.barAt(grid.beatAt(word.start));
    const following = words[index + 1];
    const line = Math.ceil(start);
    // The word on the bar line is the nearest one to it, before or after.
    const isNearest =
      !following ||
      line - start <= Math.abs(grid.barAt(grid.beatAt(following.start)) - line);
    const parts = syllables(word.text);
    const starts = syllableStarts(word, parts.length, voice);
    parts.forEach((text, i) => {
      const at = grid.barAt(grid.beatAt(starts[i] ?? word.start));
      const reach = (i === 0 && isNearest ? ON_BAR : ON_BAR_INSIDE) / quarters;
      result.push({
        text,
        at,
        bar: Math.min(lastBar, Math.max(0, Math.floor(at + reach))),
        pickup: false,
        // `что -то`: the ear splits words at the hyphen.
        word: i === 0 && !/^-\p{L}/u.test(text),
        phrase: i === 0 && word.phrase,
      });
    });
  });

  // Words right before a bar line that start a phrase belong to the bar they lead to.
  for (let i = 0; i < result.length; i++) {
    const first = result[i] as Sung;
    if (!first.phrase || first.bar >= lastBar) {
      continue;
    }
    const line = first.bar + 1;
    if (line - first.at > pickup) {
      continue;
    }
    let end = i;
    while (
      result[end]?.bar === first.bar &&
      (end === i || !result[end]?.phrase)
    ) {
      end++;
    }
    // Nothing follows on the other side of the line: it is not a pickup.
    if (result[end]?.bar !== line || result[end]?.phrase) {
      continue;
    }
    for (const sung of result.slice(i, end)) {
      sung.bar = line;
      sung.pickup = true;
    }
  }
  for (let i = 1; i < result.length; i++) {
    const sung = result[i] as Sung;
    sung.bar = Math.max(sung.bar, result[i - 1]?.bar ?? 0);
  }
  return result;
}
