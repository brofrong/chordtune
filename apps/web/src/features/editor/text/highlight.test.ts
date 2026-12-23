import { expect, test } from "bun:test";

import { highlight } from "./highlight";

test("tokens put together are the line", () => {
  for (const line of [
    "[Куплет] @A",
    "|${Em}Тёплое место, |но ${G}улицы",
    "{start_of_part: guitar-1}",
    ':8 0.6 (2.5 2.4) {h} | \\ts 3 4 "a|b"',
    "",
  ]) {
    expect(
      highlight(line)
        .map(({ text }) => text)
        .join(""),
    ).toBe(line);
  }
});

test("chords stand out", () => {
  expect(highlight("|${Em}Тёплое").map(({ kind }) => kind)).toEqual([
    "sign",
    "chord",
    null,
  ]);
});
