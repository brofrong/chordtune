import { describe, expect, test } from "bun:test";

import { parse } from "@chordtune/chord-sheet";

import { nearestStart, type Row, songSheet, spotFinder } from "./sheet";

const sheet = (text: string) => songSheet(parse(text).doc, []);
const rows = (text: string) => sheet(text).blocks.flatMap((b) => b.rows);
const shown = (row: Row | undefined) =>
  row && "cells" in row
    ? row.cells.map((cell) =>
        cell.pieces
          .map(({ chord, text }) => (chord ? `[${chord}]${text}` : text))
          .join(""),
      )
    : null;

describe("songSheet", () => {
  test("a chord inside a word takes the word into its bar", () => {
    const [row] = rows("When you were here be${G}fore, look in the ${B}eyes");
    expect(shown(row)).toEqual([
      "When you were here ",
      "be[G]fore, look in the ",
      "[B]eyes",
    ]);
  });

  test("a word over several bars stays in one of them, or they are glued", () => {
    const glue = (text: string) => {
      const [row] = rows(text);
      return row && "cells" in row && row.cells.map((cell) => cell.glued);
    };
    const across = "|${Am}до у|ле|та |${C}там|";
    expect(shown(rows(across)[0])).toEqual(["[Am]до ", "", "улета ", "[C]там"]);
    expect(glue(across)).toEqual([false, false, false, false]);
    expect(glue("|${C#m}По|${Bm}желай мне |${E}там|")).toEqual([
      true,
      false,
      false,
    ]);
  });

  test("words before the first chord take no time", () => {
    const [row] = rows("But I'm a ${G}creep");
    expect(row && "cells" in row && row.cells.map((c) => c.spans)).toEqual([
      [],
      [{ start: 0, end: 1 }],
    ]);
  });

  test("with bar lines the chords of a bar share a cell and words alone hold it", () => {
    const [row] = rows("| ${Am}one ${F}two | three | ${C}four |");
    expect(shown(row)).toEqual(["[Am]one [F]two ", "three ", "[C]four "]);
    expect(row && "cells" in row && row.cells.map((c) => c.spans[0])).toEqual([
      { start: 0, end: 1 },
      { start: 1, end: 2 },
      { start: 2, end: 3 },
    ]);
  });

  test("a line of chords alone is a row of bars", () => {
    const [row] = rows("${G}  ${B}  ${C}");
    expect(row?.kind).toBe("chords");
    expect(shown(row)).toEqual(["[G]", "[B]", "[C]"]);
  });

  test("a line without chords is only words", () => {
    expect(rows("${G}one\nla la la")[1]).toEqual({
      kind: "words",
      text: "la la la",
    });
  });

  test("bars of a tab block follow the chords before them", () => {
    const text = `\${Am}one
{start_of_alphatex}
:4 0.6 0.6 0.6 0.6 | 1.6 1.6 1.6 1.6 |
{end_of_alphatex}
\${F}two`;
    const { cells, bars } = sheet(text);
    expect(cells.map((c) => c.spans[0]?.start)).toEqual([0, 1, 2, 3]);
    expect(bars).toBe(4);
  });
});

describe("spotFinder", () => {
  test("a repeated phrase sounds in the same cells again", () => {
    const repeated = sheet("| ${G}a | ${C}b ${x2} |");
    const find = spotFinder(repeated);
    expect(repeated.bars).toBe(4);
    expect(find(2.5)).toMatchObject({ cell: 0, part: 0.5 });
    expect(nearestStart(repeated.cells[0]!, 2.4)).toBe(2);
    expect(repeated.cells[1]?.times).toBe(2);
  });

  test("the place inside a bar is a fraction of it", () => {
    const { cells } = sheet("${G}a ${C}b");
    const find = spotFinder(sheet("${G}a ${C}b"));
    expect(find(1.25)).toMatchObject({ cell: cells[1]?.id, part: 0.25 });
    expect(find(9)).toMatchObject({ cell: 1, part: 1 });
  });
});
