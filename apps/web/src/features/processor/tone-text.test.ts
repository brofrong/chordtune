import { describe, expect, test } from "bun:test";

import { RIG_PRESETS } from "@chordtune/audio";

import { presetTone, sameSound } from "./tone";
import { codeToRig, readShared, rigToCode, toneQuery } from "./tone-text";

describe("a tone as text", () => {
  test("every preset survives the way there and back", () => {
    for (const preset of RIG_PRESETS) {
      const { rig } = presetTone(preset);
      const code = rigToCode(rig);
      const back = codeToRig(code);
      expect(back && rigToCode(back)).toBe(code);
      expect(back && sameSound(back, rig)).toBe(true);
      expect(back?.tempo).toBeCloseTo(rig.tempo, 2);
      expect(code).toBe(encodeURI(code));
      expect(code.length).toBeLessThan(400);
    }
  });

  test("a link inside a message", () => {
    const { rig } = presetTone(RIG_PRESETS[3]);
    const link = `https://example.org/ru/processor?${toneQuery("Мой звук & бас", rig)}`;
    const shared = readShared(`Зацени: ${link}. Как тебе?`);
    expect(shared?.name).toBe("Мой звук & бас");
    expect(shared && sameSound(shared.rig, rig)).toBe(true);
    const escaped = readShared(
      link.replace(/tone=.*/, (code) => encodeURIComponent(code)),
    );
    expect(escaped && sameSound(escaped.rig, rig)).toBe(true);
  });

  test("unknown devices and silly numbers do no harm", () => {
    const rig = codeToRig("t9999~teleport.x:1~amp.gain:1e9,voice:none,foo:2");
    expect(rig?.chain.map(({ type }) => type)).toEqual(["amp", "output"]);
    const amp = rig?.chain[0].params as Record<string, unknown>;
    expect(amp.gain).toBe(10);
    expect(typeof amp.voice).toBe("string");
    expect(rig?.tempo).toBeLessThan(400);
  });

  test("something else is not a tone", () => {
    for (const text of ["", "привет", "t120", "https://example.org/?tone=1"]) {
      expect(readShared(text)).toBeNull();
    }
    expect(codeToRig(`t120${"~delay".repeat(60)}`)).toBeNull();
  });
});
