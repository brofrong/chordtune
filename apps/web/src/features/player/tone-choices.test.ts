import { describe, expect, test } from "bun:test";

import { rigPreset, suggestPresets } from "@chordtune/audio";

import { presetTone } from "@/features/processor/tone";

import { toneChoices, toneId } from "./tone-choices";

const ids = (...args: Parameters<typeof toneChoices>) =>
  toneChoices(...args).map(({ id }) => id);
const kino = suggestPresets({
  artist: "Кино",
  song: "Группа крови",
  instrument: "rhythm",
});
const own = {
  id: "own-1",
  name: "Мой",
  rig: rigPreset("clean")!.rig,
  updatedAt: 1,
};

describe("tones for a part", () => {
  test("are the suggested ones, the best first", () => {
    expect(ids(kino, [], null)[0]).toBe("kino-gruppa-krovi-rhythm");
    expect(ids(kino, [], null)).toHaveLength(5);
  });

  test("are never fewer than three, and for the same instrument", () => {
    const acoustic = suggestPresets({
      artist: "Никто",
      instrument: "акустика",
    });
    expect(ids(acoustic, [], null).length).toBeGreaterThanOrEqual(3);
    const bass = suggestPresets({ artist: "Никто", instrument: "бас" }, 1);
    for (const choice of toneChoices(bass, [], null)) {
      expect("preset" in choice && choice.preset.instrument).toBe("bass");
    }
  });

  test("keep what the player took before", () => {
    expect(ids(kino, [own], "own-1")).toEqual([
      "own-1",
      ...ids(kino, [], null).slice(0, 4),
    ]);
    expect(ids(kino, [], "metal")).toContain("metal");
    // Already among them, or gone since: the order is that of the suggestions.
    const second = ids(kino, [], null)[1]!;
    expect(ids(kino, [], second)).toEqual(ids(kino, [], null));
    expect(ids(kino, [], "own-1")).toEqual(ids(kino, [], null));
  });
});

test("a tone is remembered by where it came from", () => {
  const tone = presetTone(rigPreset("crunch")!, 92);
  expect(toneId(tone)).toBe("crunch");
  expect(toneId({ ...tone, name: "Мой", ownId: "own-1" })).toBe("own-1");
  expect(toneId({ ...tone, name: "Присланный" })).toBeNull();
});
