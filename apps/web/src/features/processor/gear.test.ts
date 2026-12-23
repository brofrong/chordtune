import { describe, expect, test } from "bun:test";

import { calibrate, DEFAULT_GEAR, MAX_GATE_DB, readGear } from "./gear";
import { createHowlDetector } from "./howl";

const peak = (db: number) => 10 ** (db / 20);
const many = (db: number, n = 30) => Array.from({ length: n }, () => peak(db));

describe("calibration", () => {
  test("strums land at the level the presets expect, the gate above the noise", () => {
    const result = calibrate(many(-72), many(-24));
    expect(result).toEqual({
      ok: true,
      gear: { gainDb: 14, gate: true, gateDb: -72 + 14 + 6 },
    });
  });

  test("one knock on the body does not decide", () => {
    const result = calibrate(many(-72), [...many(-24, 40), peak(0)]);
    expect(result.ok && result.gear.gainDb).toBe(14);
  });

  test("says what went wrong", () => {
    expect(calibrate(many(-80), many(-70))).toEqual({
      ok: false,
      reason: "nothing-heard",
    });
    expect(calibrate(many(-30), many(-24))).toEqual({
      ok: false,
      reason: "not-quiet",
    });
    expect(calibrate([], [])).toEqual({ ok: false, reason: "nothing-heard" });
  });

  test("the gate never eats the guitar itself", () => {
    const result = calibrate(many(-40), many(-22));
    expect(result.ok && result.gear.gateDb).toBeLessThanOrEqual(MAX_GATE_DB);
  });
});

test("damaged settings fall back one by one", () => {
  expect(readGear(null)).toEqual(DEFAULT_GEAR);
  expect(
    readGear({ volume: 7, channel: "1", inputs: { a: { gainDb: "x" } } }),
  ).toEqual({
    ...DEFAULT_GEAR,
    volume: 1,
    channel: 0,
    inputs: { a: { gainDb: 12, gate: false, gateDb: -60 } },
  });
});

describe("a whistle", () => {
  test("a loud strum is not one, a level pinned to the ceiling is", () => {
    const howls = createHowlDetector();
    const loud = { output: 0.95, limiting: 6 };
    const calm = { output: 0.3, limiting: 0 };
    expect(howls(loud, 0)).toBe(false);
    expect(howls(loud, 600)).toBe(false);
    expect(howls(calm, 650)).toBe(false);
    expect(howls(loud, 700)).toBe(false);
    expect(howls(loud, 1300)).toBe(false);
    expect(howls(loud, 1400)).toBe(true);
  });
});
