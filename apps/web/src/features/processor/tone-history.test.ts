import { describe, expect, test } from "bun:test";

import { firstTone, setParam, type Tone } from "./tone";
import {
  canRedo,
  canUndo,
  change,
  redo,
  startHistory,
  switchSide,
  toneNow,
  undo,
} from "./tone-history";

const first = firstTone();
const amp = first.rig.chain.find(({ type }) => type === "amp")!;
const gain = (value: number): Tone => ({
  ...first,
  rig: setParam(first.rig, amp.id, "gain", value),
});

describe("the way back", () => {
  test("one turn of a knob is one step, a pause starts another", () => {
    let history = startHistory(first);
    for (const [value, at] of [
      [1, 0],
      [2, 300],
      [3, 1100],
      [4, 5000],
    ]) {
      history = change(history, gain(value), { key: "gain", at });
    }
    history = undo(history);
    expect(toneNow(history)).toEqual(gain(3));
    history = undo(history);
    expect(toneNow(history)).toBe(first);
    expect(canUndo(history)).toBe(false);
    expect(toneNow(redo(redo(history)))).toEqual(gain(4));
  });

  test("two devices added in a row are two steps", () => {
    const history = change(
      change(startHistory(first), gain(1), { at: 0 }),
      gain(2),
      { at: 1 },
    );
    expect(toneNow(undo(history))).toEqual(gain(1));
  });

  test("a change after going back drops what was ahead", () => {
    const back = undo(change(startHistory(first), gain(1), { at: 0 }));
    expect(canRedo(back)).toBe(true);
    expect(canRedo(change(back, gain(2), { at: 9 }))).toBe(false);
  });
});

test("B starts as a copy of A and has its own way back", () => {
  let history = change(startHistory(first), gain(1), { at: 0 });
  history = switchSide(history, "b");
  expect(toneNow(history)).toEqual(gain(1));
  expect(canUndo(history)).toBe(false);
  history = change(history, gain(9), { at: 1 });
  expect(toneNow(switchSide(history, "a"))).toEqual(gain(1));
  expect(toneNow(switchSide(switchSide(history, "a"), "b"))).toEqual(gain(9));
});
