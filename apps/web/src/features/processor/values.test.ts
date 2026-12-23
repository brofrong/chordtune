import { describe, expect, test } from "bun:test";

import {
  FX_TYPES,
  fxKnobPosition,
  type FxNumberParam,
  fxParam,
  fxParamList,
} from "@chordtune/audio";

import { formatValue, nudge, readValue, roundValue } from "./values";

const names = { dB: "дБ", Hz: "Гц", kHz: "кГц", ms: "мс", s: "с" };
const numbers = FX_TYPES.flatMap((type) =>
  fxParamList(type).filter(
    (param): param is FxNumberParam => param.kind === "number",
  ),
);
const time = fxParam("delay", "time") as FxNumberParam;

describe("knobs", () => {
  test("an arrow always changes the value and never leaves the range", () => {
    for (const param of numbers) {
      for (const size of ["fine", "normal", "page"] as const) {
        const middle = roundValue(param, param.default);
        for (const direction of [1, -1] as const) {
          const next = nudge(param, middle, direction, size);
          expect(next).toBeWithin(param.min, param.max + 1e-9);
          const atEnd = direction > 0 ? param.max : param.min;
          if (middle !== atEnd) {
            expect(Math.sign(next - middle)).toBe(direction);
          }
        }
      }
    }
  });

  test("both ends can be reached with arrows", () => {
    for (const param of numbers) {
      let value: number = param.default;
      for (let i = 0; i < 200; i++) value = nudge(param, value, 1, "page");
      expect(fxKnobPosition(param, value)).toBeCloseTo(1, 5);
      for (let i = 0; i < 200; i++) value = nudge(param, value, -1, "page");
      expect(fxKnobPosition(param, value)).toBeCloseTo(0, 5);
    }
  });
});

test("values read the way people write them", () => {
  const show = (value: number, unit: FxNumberParam["unit"]) =>
    formatValue(value, unit, "ru", names).replaceAll(" ", " ");
  expect(show(-6, "dB")).toBe("−6 дБ");
  expect(show(2.5, "dB")).toBe("+2,5 дБ");
  expect(show(1200, "Hz")).toBe("1,2 кГц");
  expect(show(380, "ms")).toBe("380 мс");
  expect(show(3, "level")).toBe("3,0");
});

test("typed values", () => {
  const level = fxParam("output", "level") as FxNumberParam;
  const cut = fxParam("cabinet", "highCut") as FxNumberParam;
  expect(readValue("−6 дБ", level)).toBe(-6);
  expect(readValue("2,5", level)).toBe(2.5);
  expect(readValue("5к", cut)).toBe(5000);
  expect(readValue("0,4 с", time)).toBe(400);
  expect(readValue("999999", time)).toBe(time.max);
  expect(readValue("громче", level)).toBeNull();
});
