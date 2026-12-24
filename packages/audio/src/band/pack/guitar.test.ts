import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { centsBetween, detectPitchYin, midiToHz } from "../../pitch";
import { PACK_FILES } from "../packs.generated";
import type { BandNote } from "../types";
import { guitarInstrument } from "./guitar";
import { readPack } from "./pack";

const FOLDER = join(import.meta.dir, "../../../../../apps/web/public/band");
const load = async (name: "guitar" | "electric") =>
  guitarInstrument(
    name,
    readPack(await Bun.file(join(FOLDER, PACK_FILES[name])).bytes()),
  );
const guitars = [
  ["guitar", await load("guitar")],
  ["electric", await load("electric")],
] as const;

const note = (midi: number, more: Partial<BandNote> = {}): BandNote => ({
  time: 0,
  end: 1,
  midi,
  string: 1,
  gain: 1,
  muted: false,
  ...more,
});

describe.each(guitars)("recorded %s", (_name, guitar) => {
  test("every fret has another recording for the next hit", () => {
    for (let midi = 40; midi <= 84; midi++) {
      for (const gain of [0.7, 1]) {
        const keys = [0, 1].map(
          (take) => guitar.tones(note(midi, { gain, take }), 0)[0].sample.key,
        );
        expect(keys[0]).not.toBe(keys[1]);
      }
    }
  });

  test("is in tune on every fret, whichever take sounds", () => {
    for (let midi = 40; midi <= 84; midi += 3) {
      for (const take of [0, 1, 2, 3]) {
        const [{ sample, rate }] = guitar.tones(note(midi, { take }), 0);
        const from = Math.round(sample.rate * 0.3);
        const { frequency } = detectPitchYin(
          sample.read().subarray(from, from + 4096),
          sample.rate,
        );
        const off = centsBetween((frequency ?? 0) * rate, midiToHz(midi));
        // The finder may name the octave below; the note is the same.
        expect(Math.abs(off - Math.round(off / 1200) * 1200)).toBeLessThan(15);
      }
    }
  });

  test("starts at once", () => {
    for (let midi = 40; midi <= 84; midi += 2) {
      const [{ sample }] = guitar.tones(note(midi), 0);
      const samples = sample.read();
      const peak = samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
      const first = samples.findIndex((x) => Math.abs(x) > peak * 0.2);
      expect(first / sample.rate).toBeLessThan(0.02);
    }
  });

  test("a hard hit, an easy one, a slur and a palm are different sounds", () => {
    const keys = [
      note(52),
      note(52, { gain: 0.7 }),
      note(52, { muted: true }),
    ].map((one) => guitar.tones(one, 0)[0].sample.key);
    expect(new Set(keys).size).toBe(3);
    const [slur] = guitar.tones(note(52, { legato: true }), 0);
    expect(slur.attack > 0 || !keys.includes(slur.sample.key)).toBe(true);
  });

  test("notes off the neck and dead strings still sound", () => {
    for (const one of [
      note(30),
      note(95),
      note(50, { muted: true, dead: true }),
      note(50, { muted: true, dead: true, dampAll: true }),
    ]) {
      expect(guitar.tones(one, 0)).toHaveLength(1);
    }
  });
});
