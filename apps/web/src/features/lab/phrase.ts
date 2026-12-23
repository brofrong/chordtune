import type { LabSong } from "./lab-song";
import { firstAfter, fitFont, type Frame } from "./stage";
import type { Word } from "./words";

/** The next line comes up this long before its first word. */
const EARLY_BARS = 0.45;

const rows = new WeakMap<LabSong, Word[][]>();

/** The words of a song by lines. */
export function wordRows(song: LabSong): Word[][] {
  let lines = rows.get(song);
  if (!lines) {
    lines = [];
    for (const word of song.words) {
      (lines[word.row] ??= []).push(word);
    }
    rows.set(song, lines);
  }
  return lines;
}

/** The line being sung or about to be; null in a long stretch without words. */
export function rowAt(song: LabSong, bar: number, quiet = 1): number | null {
  const next = firstAfter(song.words, bar + EARLY_BARS);
  const word = song.words[next - 1];
  if (word && bar < word.end + quiet) {
    return word.row;
  }
  const coming = song.words[next];
  return coming && coming.start - bar < quiet + 1 ? coming.row : null;
}

/** One line of words with the sung one lit, and the next line under it. */
export function paintPhrase(
  frame: Frame,
  song: LabSong,
  {
    x,
    y,
    width,
    size,
    center = false,
    lines = 2,
  }: {
    x: number;
    /** Middle of the first line. */
    y: number;
    width: number;
    size: number;
    center?: boolean;
    lines?: number;
  },
) {
  const { c, ink, bar } = frame;
  const row = rowAt(song, bar, 4);
  if (row === null) {
    return;
  }
  const all = wordRows(song);
  c.textAlign = "left";
  c.textBaseline = "middle";
  const now = all[row] ?? [];
  c.font = `600 ${size}px ${ink.font}`;
  // A long line breaks in two before its letters get too small to read from a stand.
  const long = c.measureText(textOf(now)).width * LEAST > width;
  const half = Math.ceil(now.length / 2);
  const shown = long
    ? [now.slice(0, half), now.slice(half)]
    : all.slice(row, row + lines);
  shown.forEach((words, index) => {
    const main = long || index === 0;
    fitFont(
      frame,
      textOf(words),
      main ? size : size * 0.74,
      width,
      main ? 600 : 500,
    );
    const wide = c.measureText(textOf(words)).width;
    let at = center ? x + (width - wide) / 2 : x;
    for (const word of words) {
      const sung = main && bar >= word.start && bar < word.end;
      c.fillStyle = sung ? ink.chord : ink.text;
      c.globalAlpha = !main ? 0.45 : bar >= word.end ? 0.5 : 1;
      c.fillText(word.text, at, y + index * size * 1.35);
      at += c.measureText(`${word.text} `).width;
    }
  });
  c.globalAlpha = 1;
}

/** Letters may shrink to this share of their size. */
const LEAST = 0.8;

const textOf = (words: readonly Word[]) =>
  words.map(({ text }) => text).join(" ");
