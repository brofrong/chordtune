import { describe, expect, test } from "bun:test";

import {
  FX_MODULES,
  FX_TYPES,
  fxParamList,
  RIG_PRESETS,
} from "@chordtune/audio";

import en from "../../../messages/en.json";
import ru from "../../../messages/ru.json";
import { PRESET_GROUPS, searchPresets } from "./preset-search";
import { songTones } from "./song-tone";

describe("looking for a preset", () => {
  test("in either alphabet and by any of the words", () => {
    const found = (query: string) =>
      searchPresets(query, null).map(({ name }) => name.ru);
    expect(found("ac/dc").length).toBeGreaterThan(0);
    expect(found("металлика")).toEqual(found("metallica"));
    expect(found("металлика").length).toBeGreaterThan(0);
    expect(found("такого тона нет")).toEqual([]);
    expect(found("")).toHaveLength(RIG_PRESETS.length);
  });

  test("the tags cover all of them", () => {
    const tagged = PRESET_GROUPS.flatMap((group) => searchPresets("", group));
    expect(tagged).toHaveLength(RIG_PRESETS.length);
  });
});

describe("a preset for a song", () => {
  const song = {
    id: "1",
    song: { title: "Back in Black" },
    artist: { name: "AC/DC" },
    tempo: 92,
    parts: [
      { id: "v", name: "Вокал", instrument: "voice" },
      { id: "g", name: "Ритм-гитара", instrument: "guitar" },
      { id: "b", name: "Бас", instrument: "bass" },
    ],
  } as unknown as Parameters<typeof songTones>[0];

  test("starts from the first part that can be played", () => {
    const tones = songTones(song, null);
    expect(tones.part).toBe("g");
    expect(tones.parts.map(({ id }) => id)).toEqual(["g", "b"]);
    expect(tones.suggestions[0].preset.instrument).toBe("guitar");
  });

  test("a bass part gets a bass tone", () => {
    const [best] = songTones(song, "b").suggestions;
    expect(best.preset.instrument).toBe("bass");
  });

  test("a song with chords only still has something to offer", () => {
    const bare = { ...song, parts: [] };
    expect(songTones(bare, null).part).toBe("rhythm");
    expect(songTones(bare, "bass").suggestions[0].preset.instrument).toBe(
      "bass",
    );
  });
});

/** `messages.fx.amp.params.gain` by its path. */
const at = (messages: unknown, path: string[]) =>
  path.reduce<unknown>(
    (level, key) => (level as Record<string, unknown> | undefined)?.[key],
    messages,
  );

test("every device, knob and choice has a name in both languages", () => {
  const missing: string[] = [];
  for (const [language, messages] of Object.entries({ ru, en })) {
    for (const type of FX_TYPES) {
      const keys = [
        FX_MODULES[type].labelKey,
        ...fxParamList(type).flatMap((param) => [
          param.labelKey,
          ...(param.kind === "choice"
            ? param.options.map(({ labelKey }) => labelKey)
            : []),
        ]),
      ];
      for (const key of keys) {
        const text = at(messages, key.split("."));
        if (typeof text !== "string" || !text)
          missing.push(`${language} ${key}`);
      }
    }
  }
  expect(missing).toEqual([]);
});
