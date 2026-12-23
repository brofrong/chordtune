import { describe, expect, test } from "bun:test";

import { RIG_PRESETS, rigPreset } from "@chordtune/audio";

import {
  addDevice,
  devicesOf,
  firstTone,
  moveDevice,
  orderDevices,
  presetTone,
  removeDevice,
  rigChanges,
  sameSound,
  setEnabled,
  setParam,
} from "./tone";

const rig = presetTone(rigPreset("acdc-rhythm") ?? RIG_PRESETS[0]).rig;
const types = (of = rig) => devicesOf(of).map(({ type }) => type);

describe("the chain", () => {
  test("every preset ends in exactly one output", () => {
    for (const preset of RIG_PRESETS) {
      const { chain } = presetTone(preset).rig;
      expect(chain.filter(({ type }) => type === "output")).toHaveLength(1);
      expect(chain.at(-1)?.type).toBe("output");
    }
  });

  test("a new device stands where it usually does", () => {
    const amp = types().indexOf("amp");
    const { rig: next, id } = addDevice(rig, "overdrive");
    expect(types(next).indexOf("overdrive")).toBeLessThanOrEqual(amp);
    expect(devicesOf(next).some((slot) => slot.id === id)).toBe(true);
    const { rig: echo } = addDevice(rig, "delay");
    expect(types(echo).indexOf("delay")).toBeGreaterThan(
      types(echo).indexOf("amp"),
    );
    expect(echo.chain.at(-1)?.type).toBe("output");
  });

  test("devices move one place and stop at the ends", () => {
    const [first, second] = devicesOf(rig);
    expect(devicesOf(moveDevice(rig, first.id, 1))[1].id).toBe(first.id);
    expect(devicesOf(moveDevice(rig, second.id, -1))[0].id).toBe(second.id);
    expect(moveDevice(rig, first.id, -1)).toBe(rig);
  });

  test("an order that lost a device is not taken", () => {
    const ids = devicesOf(rig).map(({ id }) => id);
    expect(orderDevices(rig, ids.slice(1))).toBe(rig);
    expect(
      devicesOf(orderDevices(rig, ids.toReversed())).map(({ id }) => id),
    ).toEqual(ids.toReversed());
  });

  test("tempo does not make it another sound, a knob does", () => {
    const amp = devicesOf(rig).find(({ type }) => type === "amp")!;
    expect(sameSound(rig, { ...rig, tempo: 77 })).toBe(true);
    expect(sameSound(rig, setParam(rig, amp.id, "gain", 1.2))).toBe(false);
  });
});

describe("the way from one rig to another", () => {
  const amp = devicesOf(rig).find(({ type }) => type === "amp")!;

  test("a knob and a switch are sent one by one", () => {
    const next = setEnabled(
      setParam(rig, amp.id, "gain", 1.2),
      amp.id,
      !amp.enabled,
    );
    expect(rigChanges(rig, { ...next, tempo: 99 })).toEqual([
      { type: "tempo", tempo: 99 },
      { type: "param", slot: amp.id, param: "gain", value: 1.2 },
      { type: "enabled", slot: amp.id, enabled: !amp.enabled },
    ]);
    expect(rigChanges(rig, rig)).toEqual([]);
  });

  test("another set or order needs the whole rig", () => {
    expect(rigChanges(rig, removeDevice(rig, amp.id))).toBeNull();
    expect(rigChanges(rig, moveDevice(rig, amp.id, -1))).toBeNull();
    expect(rigChanges(rig, firstTone().rig)).toBeNull();
  });
});
