import { expect, test } from "bun:test";

import {
  findBar,
  type LayoutOptions,
  layoutRows,
  rowAt,
  rowsHeight,
  tickOfX,
  xOfTick,
} from "./layout";
import { emptyBar, writeBar } from "./notes";

const options: LayoutOptions = {
  width: 600,
  quarterWidth: 40,
  minBeat: 20,
  maxBars: 4,
  pad: 8,
  rowHeight: () => 100,
};
const full = writeBar({
  ticks: 1920,
  marks: [],
  notes: Array.from({ length: 16 }, (_, i) => ({
    start: i * 120,
    end: i * 120 + 120,
    tie: false,
    string: 1,
    fret: 1,
    effects: {},
    props: { text: null, syllable: null, palmMute: false, letRing: false },
  })),
});
const time: [number, number] = [4, 4];

test("rows fill the width and busy bars take more of it", () => {
  const bars = [emptyBar(time), full, emptyBar(time), emptyBar(time)];
  const rows = layoutRows({ time, bars }, 4, options);
  expect(rows.map((row) => row.bars.map((bar) => bar.bar))).toEqual([
    [0, 1],
    [2, 3],
  ]);
  const [first] = rows;
  const last = first?.bars.at(-1);
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBeCloseTo(600);
  expect(last?.width ?? 0).toBeGreaterThan((first?.bars[0]?.width ?? 0) * 1.5);
  expect(rowsHeight(rows)).toBe(200);
});

test("a tick and its place agree", () => {
  const [row] = layoutRows({ time, bars: [full] }, 1, options);
  const bar = row?.bars[0];
  if (!bar) {
    throw new Error("no bar");
  }
  for (const tick of [0, 120, 600, 1800]) {
    expect(tickOfX(bar, xOfTick(bar, tick) + 0.01)).toBe(tick);
  }
});

test("bars past the end of the part are drawn empty and found", () => {
  const rows = layoutRows({ time, bars: [] }, 9, options);
  expect(findBar(rows, 8)?.box.bar).toBe(8);
  expect(findBar(rows, 9)).toBeNull();
  expect(rowAt(rows, 150)).toBe(1);
});
