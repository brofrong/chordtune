import { expect, test } from "bun:test";

import { changeInstrument, newPart, tuningOf } from "./instrument";
import { editPart, partSource, songPart } from "./part";

test("a new part has every bar of the song and an id of its own", () => {
  const first = newPart([], "guitar", 3, [4, 4]);
  const second = first && newPart([first], "guitar", 3, [4, 4]);
  expect(first?.bars).toHaveLength(3);
  expect([first?.id, second?.id]).toEqual(["guitar-1", "guitar-2"]);
  expect(second?.name).toBe("Гитара 2");
  expect(first && tuningOf(first)).toBe("standard");
});

test("a guitar becomes a piano and back with the same sound", () => {
  const guitar = newPart([], "guitar", 1, [4, 4]);
  if (!guitar) {
    throw new Error("no part");
  }
  const { part } = editPart({
    ...songPart(guitar),
    source: ":4 (3.6 2.5) 0.3 r 1.2",
  });
  const piano = changeInstrument(part, "piano");
  expect(piano.strings).toEqual([]);
  expect(partSource(piano)).toContain("g2");
  const back = changeInstrument(piano, "guitar");
  expect(changeInstrument(back, "piano").bars).toEqual(piano.bars);
});
