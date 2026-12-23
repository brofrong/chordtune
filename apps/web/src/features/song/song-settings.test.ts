import { describe, expect, test } from "bun:test";

import { DEFAULT_SETTINGS, readSongSettings } from "./song-settings";

describe("readSongSettings", () => {
  test("nothing saved or broken storage is the author's version", () => {
    for (const raw of [null, "", "{", "[]", "7", "null"]) {
      expect(readSongSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  test("keeps what is valid and drops the rest", () => {
    expect(
      readSongSettings(
        JSON.stringify({
          capo: 3,
          transpose: 40,
          simple: true,
          view: "neck",
          part: 5,
          zenMode: "strip",
          tones: { lead: "kino-solo", bass: 4 },
        }),
      ),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      capo: 3,
      simple: true,
      view: "neck",
      tones: { lead: "kino-solo" },
    });
  });
});
