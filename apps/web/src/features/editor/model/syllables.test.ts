import { expect, test } from "bun:test";

import { parse } from "@chordtune/chord-sheet";

import { songMap } from "./song-map";
import { insertSections } from "./structure";
import { chordStops, stopAt } from "./syllables";

const split = (text: string) => {
  const stops = chordStops(text);
  return stops.map((stop, i) => text.slice(stop, stops[i + 1])).join("·");
};

test("a chord stands at syllables", () => {
  expect(split("Тёплое место")).toBe("Тёп·ло·е ·мес·то");
  expect(split("no surprises")).toBe("no ·surp·ri·ses");
  expect(split("  в ночь, ")).toBe("в ·ночь, ");
  expect(chordStops(" ")).toEqual([0]);
});

test("a tapped letter means its syllable", () => {
  expect(stopAt("Тёплое", 2)).toBe(0);
  expect(stopAt("Тёплое", 4)).toBe(3);
});

test("pasted sections keep the recording of the rest in place", () => {
  const song = {
    doc: parse("[A]\n|${Am}|${C}|\n[B]\n|${G}|").doc,
    parts: [],
    recording: {
      transcriptionId: null,
      youtubeId: null,
      barStarts: [0, 2, 4, 6],
    },
  };
  const next = insertSections(song, 0, parse("[X]\n|${D}|").doc.sections);
  expect(next.doc.sections.map(({ label }) => label)).toEqual(["A", "X", "B"]);
  expect(songMap(next.doc).count).toBe(4);
  expect(next.recording?.barStarts).toHaveLength(5);
  expect(next.recording?.barStarts.at(-1)).toBe(6);
});
