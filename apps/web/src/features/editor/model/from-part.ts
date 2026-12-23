import type { SongDoc } from "@chordtune/chord-sheet";

import type { BarHead } from "../parts/part-grid";
import type { BarAction } from "../parts/use-part-editing";
import { wordPlace } from "../song/pointing";
import { barChords, songMap } from "./song-map";
import {
  cellRange,
  deleteBars,
  duplicateBars,
  insertBar,
  mergeBar,
  readCell,
  type Song,
  splitBar,
} from "./structure";

/**
 * An edit of bars asked for from a part, done to the whole song. Gives the bar to go on from;
 * `null` when there is nothing to do it to.
 */
export function editBars(
  song: Song,
  action: BarAction,
  first: number,
  last: number,
): { song: Song; bar: number } | null {
  const { cellAt } = songMap(song.doc);
  const from = cellAt[first];
  const to = cellAt[last];
  if (from === undefined || to === undefined) {
    return null;
  }
  const range = cellRange(from, to);
  const [next, bar] = ((): [Song, number] => {
    switch (action) {
      case "insert":
        return [insertBar(song, to, "after"), last + 1];
      case "insertBefore":
        return [insertBar(song, from, "before"), first];
      case "duplicate":
        return [duplicateBars(song, range), last + 1];
      case "delete":
        return [deleteBars(song, range), first];
      case "split":
        return [splitBar(song, from, middleOf(song, from)), first];
      case "merge":
        return [mergeBar(song, from), first];
    }
  })();
  return next === song
    ? null
    : { song: next, bar: Math.min(bar, songMap(next.doc).count - 1) };
}

/** Where a bar is cut from a part: at its second chord, else at the word in its middle. */
function middleOf(song: Song, cell: number): number {
  const { text, marks } = readCell(song, cell);
  const second = marks.find(
    ({ item, pos }) => item.type === "chord" && pos > 0,
  );
  return second?.pos ?? wordPlace(text, text.length / 2);
}

/** Chords and section names above the bars of a part. */
export function headsOf(doc: SongDoc): BarHead[] {
  const { lines } = songMap(doc);
  const labels = new Map<number, string>();
  doc.sections.forEach((section, s) => {
    const bar = lines[s]?.flat().find(({ plays }) => plays.length > 0)
      ?.plays[0];
    if (bar !== undefined && section.label) {
      labels.set(bar, section.label);
    }
  });
  return barChords(doc).map((chords, bar) => ({
    chords,
    label: labels.get(bar) ?? null,
  }));
}
