import { expect, test } from "bun:test";

import { byLetter } from "./letters";

test("groups by the first letter, Ё with Е, digits apart", () => {
  const names = ["Аквариум", "ДДТ", "Ёлка", "Radiohead", "5'nizza"];
  expect(
    byLetter(names.map((name) => ({ name }))).map(({ letter, items }) => [
      letter,
      items.length,
    ]),
  ).toEqual([
    ["А", 1],
    ["Д", 1],
    ["Е", 1],
    ["R", 1],
    ["#", 1],
  ]);
});
