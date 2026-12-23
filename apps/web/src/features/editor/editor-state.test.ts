import { describe, expect, test } from "bun:test";

import {
  draftOf,
  EMPTY_SONG,
  hasErrors,
  readText,
  saveInput,
  stateOf,
  type StoredSong,
  textOf,
} from "./editor-state";
import { insertBar } from "./model/structure";
import { partSource } from "./parts/part";

const SONG: StoredSong = {
  ...EMPTY_SONG,
  artist: "Кино",
  title: "Группа крови",
  capo: 2,
  tempo: 132,
  key: "Em",
  zenMode: "strip",
  notes: "Первая строка\n\nВторая",
  content:
    "[Куплет]\n|${Em}Тёплое место, |но ${G}улицы ждут|\n|${D}Отпечатков |${Am}ног|",
  rhythms: [],
  voicings: { Em: [0, 2, 2, 0, 0, 0] },
  parts: [
    {
      id: "guitar-1",
      name: "Гитара",
      instrument: "guitar",
      program: 25,
      strings: [40, 45, 50, 55, 59, 64],
      capo: 2,
      volume: 0.8,
      pan: -0.2,
      preset: null,
      source: ":8 0.6 2.5 2.4 0.3 0.2 0.1 0.2 0.3 | r.1 | r.1 | 3.2.1",
    },
    {
      id: "drums",
      name: "Ударные",
      instrument: "drums",
      program: 0,
      strings: [],
      capo: 0,
      volume: 0.8,
      pan: 0,
      preset: null,
      source: ":4 bd sn bd sn | bd sn bd sn | bd sn bd sn | bd sn bd sn",
    },
  ],
  recording: {
    transcriptionId: null,
    youtubeId: "abcdefghijk",
    barStarts: [0.5, 2.3, 4.1, 5.9, 7.7],
  },
};

describe("the song as text", () => {
  test("there and back loses nothing", () => {
    const state = stateOf(SONG);
    const { state: back, diagnostics } = readText(state, textOf(state));
    expect(hasErrors(diagnostics)).toBe(false);
    expect(draftOf(back, null, 1)).toEqual(draftOf(state, null, 1));
  });

  test("a part that did not change keeps its bars", () => {
    const state = stateOf(SONG);
    const { state: back } = readText(
      state,
      textOf(state).replace("Тёплое", "Тёмное"),
    );
    expect(back.song.parts[0]?.bars).toBe(state.song.parts[0]?.bars as never);
  });

  test("edits of the bars are in the text", () => {
    const state = stateOf(SONG);
    const edited = { ...state, song: insertBar(state.song, 1, "after") };
    const { state: back } = readText(edited, textOf(edited));
    expect(back.song.parts.map(partSource)).toEqual(
      edited.song.parts.map(partSource),
    );
    expect(back.song.recording?.barStarts).toHaveLength(6);
  });

  test("a mistake is reported at its line", () => {
    const state = stateOf(SONG);
    const text = `${textOf(state)}{start_of_part: solo}\ninstrument: guitar\n\n5.9 | 3.1\n{end_of_part}`;
    const { diagnostics } = readText(state, text);
    expect(hasErrors(diagnostics)).toBe(true);
    expect(diagnostics.find((d) => d.severity === "error")?.line).toBe(
      text.split("\n").length - 1,
    );
  });
});

test("an untouched part is stored exactly as it came", () => {
  expect(draftOf(stateOf(SONG), null).parts).toEqual(SONG.parts);
});

describe("saveInput", () => {
  test("sends parts and the recording along with the text", () => {
    const input = saveInput(stateOf(SONG), false);
    expect(input.content).toBe(SONG.content);
    expect(input.parts).toHaveLength(2);
    expect(input.recording).toEqual(SONG.recording);
    expect(input.artist).toEqual({ name: "Кино" });
    expect(input.capo).toBe(2);
  });

  test("leaves out shapes of chords that are gone and names a nameless part", () => {
    const state = stateOf({
      ...SONG,
      voicings: { Em: [0, 2, 2, 0, 0, 0], F: [1, 3, 3, 2, 1, 1] },
    });
    const [first, ...others] = state.song.parts;
    const parts = first ? [{ ...first, name: "  " }, ...others] : [];
    const input = saveInput(
      { ...state, song: { ...state.song, parts } },
      false,
    );
    expect(Object.keys(input.voicings)).toEqual(["Em"]);
    expect(input.parts[0]?.name).toBe("guitar-1");
  });

  test("a copy does not take someone's own recording, only the public one", () => {
    const recording = {
      transcriptionId: "00000000-0000-4000-8000-000000000001",
      youtubeId: "abcdefghijk",
      barStarts: [0.5, 2.3, 4.1, 5.9, 7.7],
    };
    const state = stateOf({ ...SONG, recording });
    expect(saveInput(state, false).recording).toEqual(recording);
    expect(saveInput(state, true).recording).toEqual({
      ...recording,
      transcriptionId: null,
    });
  });

  test("a picked artist counts while its name stands, the tempo stays within limits", () => {
    const state = stateOf(SONG);
    const deezerPick = { deezerId: 7, name: "Кино" };
    const picked = saveInput({ ...state, deezerPick }, false);
    expect(picked.artist).toEqual({ deezerId: 7, name: "Кино" });
    const fields = { ...state.fields, artist: "Кино 2", tempo: 9000 };
    const renamed = saveInput({ ...state, deezerPick, fields }, false);
    expect(renamed.artist).toEqual({ name: "Кино 2" });
    expect(renamed.tempo).toBe(300);
  });
});
