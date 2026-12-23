/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { parse } from "@chordtune/chord-sheet";

import { wrapGroups } from "./line-view";

/** Each group's texts, chords in brackets. */
function groups(source: string) {
  const line = parse(source).doc.sections[0]?.lines[0];
  return wrapGroups(line?.type === "line" ? line.items : []).map((group) =>
    group
      .map(
        ({ marks, text }) =>
          marks
            .map(({ item }) => (item.type === "chord" ? `[${item.chord}]` : ""))
            .join("") + text,
      )
      .join("+"),
  );
}

describe("a line wraps", () => {
  test("between words, not where a chord is inside one", () => {
    expect(groups("${Am}порвать не может се${C}ть, ${G}да")).toEqual([
      "[Am]порвать не может ",
      "се+[C]ть, ",
      "[G]да",
    ]);
  });

  test("a word with several chords stays whole", () => {
    expect(groups("о${Am}го${C}нь ${G}да")).toEqual([
      "о+[Am]го+[C]нь ",
      "[G]да",
    ]);
  });

  test("a word too short for its chord stays with the next one", () => {
    expect(groups("${Am7}я се${C}ть")).toEqual(["[Am7]я се+[C]ть"]);
  });

  test("chords without words as before", () => {
    expect(groups("${F} ${Am} ${G}")).toEqual(["[F] ", "[Am] ", "[G]"]);
  });
});
