import { chordStops, stopAt } from "../model/syllables";

export type Letter = { cell: number; pos: number };

/** A stretch of words on the screen that knows where it starts in its bar. */
const PIECE = "[data-pos]";

function nearest(pieces: readonly HTMLElement[], x: number, y: number) {
  let best: { piece: HTMLElement; distance: number } | null = null;
  for (const piece of pieces) {
    const box = piece.getBoundingClientRect();
    const dx = Math.max(box.left - x, 0, x - box.right);
    const dy = Math.max(box.top - y, 0, y - box.bottom);
    // The right line matters more than the right word.
    const distance = dx + dy * 4;
    if (!best || distance < best.distance) {
      best = { piece, distance };
    }
  }
  return best?.piece;
}

/** The letter under a point of the screen, in the bar there. */
export function letterAt(x: number, y: number): Letter | null {
  const cell = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-cell]");
  if (!cell) {
    return null;
  }
  const id = Number(cell.dataset.cell);
  const piece = nearest([...cell.querySelectorAll<HTMLElement>(PIECE)], x, y);
  if (!piece) {
    return { cell: id, pos: 0 };
  }
  const start = Number(piece.dataset.pos);
  const node = piece.querySelector("[data-words]")?.firstChild;
  const length = node?.textContent?.length ?? 0;
  if (!node) {
    return { cell: id, pos: start };
  }
  const range = document.createRange();
  for (let i = 0; i < length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    if (x < range.getBoundingClientRect().right) {
      return { cell: id, pos: start + i };
    }
  }
  return { cell: id, pos: start + Math.max(0, length - 1) };
}

/** Where a chord dropped at this letter goes. */
export const chordPlace = (text: string, letter: Letter): Letter => ({
  ...letter,
  pos: stopAt(text, letter.pos),
});

/** The start of a word nearest to a letter: a bar line never cuts one. */
export function wordPlace(text: string, pos: number): number {
  const starts = [
    ...[...text.matchAll(/\S+\s*/g)].map(({ index }) => index),
    text.length,
  ];
  return starts.reduce((best, at) =>
    Math.abs(at - pos) < Math.abs(best - pos) ? at : best,
  );
}

/** Where a letter is on the screen, for the mark that shows where a drag will drop. */
export function boxOf(
  root: HTMLElement,
  { cell, pos }: Letter,
): DOMRect | null {
  const pieces = [
    ...root.querySelectorAll<HTMLElement>(`[data-cell="${cell}"] ${PIECE}`),
  ];
  const piece =
    pieces.findLast((one) => Number(one.dataset.pos) <= pos) ?? pieces[0];
  if (!piece) {
    return null;
  }
  const box = piece.getBoundingClientRect();
  const node = piece.querySelector("[data-words]")?.firstChild;
  const at = pos - Number(piece.dataset.pos);
  const length = node?.textContent?.length ?? 0;
  if (!node || at <= 0) {
    return box;
  }
  const range = document.createRange();
  range.setStart(node, Math.min(at, length));
  range.setEnd(node, Math.min(at + 1, length));
  const letter = range.getBoundingClientRect();
  return new DOMRect(letter.left, box.top, letter.width, box.height);
}

/** The next place for a chord in the text of a bar; `null` past its ends. */
export function nextStop(text: string, pos: number, by: 1 | -1): number | null {
  const stops = chordStops(text);
  return (
    (by > 0
      ? stops.find((stop) => stop > pos)
      : stops.findLast((stop) => stop < pos)) ?? null
  );
}
