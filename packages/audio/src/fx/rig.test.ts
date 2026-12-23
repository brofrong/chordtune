import { describe, expect, test } from "bun:test";

import {
  FX_MODULES,
  FX_TYPES,
  fxKnobPosition,
  fxKnobValue,
  fxParamList,
} from "./modules";
import {
  createRig,
  createSlot,
  nextSlotId,
  parseRig,
  RigError,
  serializeRig,
} from "./rig";

const rig = createRig(
  [
    createSlot("overdrive", { drive: 7 }),
    createSlot("amp", { voice: "british" }),
    createSlot("overdrive", {}, { enabled: false }),
  ],
  96,
);

describe("module descriptions", () => {
  test("every setting has a label, a default in range and a knob that travels", () => {
    const labels = new Set<string>();
    for (const type of FX_TYPES) {
      expect(FX_MODULES[type].type).toBe(type);
      for (const param of fxParamList(type)) {
        expect(labels.has(param.labelKey)).toBe(false);
        labels.add(param.labelKey);
        if (param.kind === "choice") {
          expect(param.options.map(({ value }) => value)).toContain(
            param.default,
          );
          continue;
        }
        expect(param.default).toBeGreaterThanOrEqual(param.min);
        expect(param.default).toBeLessThanOrEqual(param.max);
        const back = fxKnobValue(param, fxKnobPosition(param, param.default));
        expect(back).toBeCloseTo(param.default, 6);
        expect(fxKnobValue(param, 0)).toBeCloseTo(param.min, 6);
        expect(fxKnobValue(param, 1)).toBeCloseTo(param.max, 6);
      }
    }
  });
});

describe("rig", () => {
  test("goes to JSON and back unchanged", () => {
    expect(parseRig(serializeRig(rig))).toEqual(rig);
  });

  test("gives two pedals of a type their own ids", () => {
    expect(rig.chain.map(({ id }) => id)).toEqual([
      "overdrive",
      "amp",
      "overdrive-2",
    ]);
    expect(nextSlotId(rig, "overdrive")).toBe("overdrive-3");
    expect(nextSlotId(rig, "delay")).toBe("delay");
  });

  test("repairs settings: out of range, missing, unknown", () => {
    const { chain, tempo } = parseRig({
      version: 1,
      tempo: 9000,
      chain: [
        { id: "a", type: "amp", params: { gain: 99, voice: "x", other: 1 } },
        { id: "b", type: "delay" },
      ],
    });
    expect(tempo).toBe(300);
    expect(chain[0]).toEqual(createSlot("amp", { gain: 10 }, { id: "a" }));
    expect(chain[1]).toEqual(createSlot("delay", {}, { id: "b" }));
  });

  test("refuses what is not a rig", () => {
    const slot = { id: "a", type: "amp" };
    for (const bad of [
      null,
      "{",
      [],
      { version: 2, chain: [] },
      { version: 1 },
      { version: 1, chain: [null] },
      { version: 1, chain: [{ id: "a", type: "toString" }] },
      { version: 1, chain: [{ type: "amp" }] },
      { version: 1, chain: [slot, slot] },
      {
        version: 1,
        chain: Array.from({ length: 25 }, (_, i) => ({ ...slot, id: `${i}` })),
      },
    ]) {
      expect(() => parseRig(bad)).toThrow(RigError);
    }
  });
});
