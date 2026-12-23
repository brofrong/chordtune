import { expect, test } from "bun:test";

import type { ArrangementView } from "@/lib/trpc";

import { findLocal } from "./find-local";

const song = (artist: string, title: string, content: string) =>
  ({
    artist: { name: artist },
    song: { title },
    content,
  }) as unknown as ArrangementView;

const SONGS = [
  song("LUMEN", "Гореть", "${Am}Зачем твои гла${G}за"),
  song("Radiohead", "Creep", "When you were ${G}here before"),
  song("Здесь", "Lumen", "La"),
];
const titles = (q: string) => findLocal(SONGS, q).map((s) => s.song.title);

test("by title, artist and a line across chords", () => {
  expect(titles("")).toHaveLength(3);
  expect(titles("creep radio")).toEqual(["Creep"]);
  expect(titles("lumen")).toEqual(["Гореть", "Lumen"]);
  expect(titles("твои глаза")).toEqual(["Гореть"]);
  expect(titles("were  HERE")).toEqual(["Creep"]);
  expect(titles("нет такой")).toEqual([]);
});
