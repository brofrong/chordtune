import { describe, expect, test } from "bun:test";

import { syllables } from "./syllables";

describe("syllables", () => {
  test("Russian words split before a consonant and between two", () => {
    expect(syllables("погасли")).toEqual(["по", "гас", "ли"]);
    expect(syllables("зелёная")).toEqual(["зе", "лё", "на", "я"]);
    expect(syllables("большой,")).toEqual(["боль", "шой,"]);
    expect(syllables("мир")).toEqual(["мир"]);
  });

  test("English vowels in a row are one sound, a final e is silent", () => {
    expect(syllables("house")).toEqual(["house"]);
    expect(syllables("time")).toEqual(["time"]);
    expect(syllables("window")).toEqual(["win", "dow"]);
    expect(syllables("don't")).toEqual(["don't"]);
  });

  test("what has no vowels stays whole", () => {
    expect(syllables("—")).toEqual(["—"]);
    expect(syllables("в")).toEqual(["в"]);
  });
});
