import { beforeAll, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, artist } from "../db/schema";
import { noopSearch } from "../search";
import { createTestDb, createUser } from "../test/db";
import {
  artistGenres,
  artistsById,
  artistsPage,
  collectionList,
} from "./browse";
import { chartPage } from "./catalog";
import type { CollectionId } from "./collections";
import type { Genre } from "./genres";
import { saveArrangement } from "./save-arrangement";

let db: Database;

async function add(name: string, title: string, chords: string, views = 0) {
  const saved = await saveArrangement(db, noopSearch, {
    authorId: "alice",
    input: {
      artist: { name },
      song: { title },
      content: chords
        .split(" ")
        .map((chord) => `\${${chord}}la `)
        .join(""),
      rhythms: [],
      capo: null,
      tempo: null,
      key: null,
      notes: "",
      tuning: "standard",
      voicings: {},
      zenMode: null,
    },
  });
  await db
    .update(arrangement)
    .set({ viewCount: views })
    .where(eq(arrangement.id, saved.id));
  return saved;
}

const setGenres = (name: string, genres: Genre[]) =>
  db.update(artist).set({ genres }).where(eq(artist.name, name));

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, "alice");
  await add("Кино", "Звезда", "Am C G", 50);
  await add("Кино", "Пачка", "Em C G D", 40);
  await add("Кино", "Кукушка", "Am Em", 30);
  await add("Ёлка", "Прованс", "Am F", 5);
  await add("Ария", "Штиль", "Em C", 20);
  await add("Radiohead", "Creep", "G B C Cm", 100);
  await add("5'nizza", "Солдат", "Am C G Em D A E Dm");
  const draft = await add("Черновик", "Нет", "Am");
  await db
    .update(arrangement)
    .set({ status: "draft" })
    .where(eq(arrangement.id, draft.id));
  await setGenres("Кино", ["russian-rock", "rock"]);
  await setGenres("Ария", ["metal"]);
  await setGenres("Radiohead", ["rock"]);
  await setGenres("Черновик", ["bard"]);
});

const names = async (page: ReturnType<typeof artistsPage>) =>
  (await page).items.map((item) => item.name);

test("artists by popularity and by name, the reader's alphabet first", async () => {
  expect(
    await names(artistsPage(db, { sort: "popular", locale: "ru" })),
  ).toEqual(["Кино", "Radiohead", "Ария", "Ёлка", "5'nizza"]);
  expect(await names(artistsPage(db, { sort: "name", locale: "ru" }))).toEqual([
    "Ария",
    "Ёлка",
    "Кино",
    "Radiohead",
    "5'nizza",
  ]);
  expect(
    (await names(artistsPage(db, { sort: "name", locale: "en" })))[0],
  ).toBe("Radiohead");
});

test("artists of a genre, page by page", async () => {
  const page = (offset: number) =>
    artistsPage(db, {
      sort: "popular",
      genre: "rock",
      locale: "ru",
      offset,
      limit: 1,
    });
  expect(await page(0)).toMatchObject({
    items: [{ name: "Кино", songCount: 3 }],
    next: 1,
  });
  expect(await page(1)).toMatchObject({
    items: [{ name: "Radiohead" }],
    next: null,
  });
});

test("search hits keep their order; artists with drafts only are not shown", async () => {
  const rows = await db.select().from(artist);
  const id = (name: string) => rows.find((row) => row.name === name)?.id ?? "";
  const hits = [id("Ария"), id("Черновик"), id("Кино")];
  expect((await artistsById(db, hits)).map((item) => item.name)).toEqual([
    "Ария",
    "Кино",
  ]);
  expect(await artistsById(db, hits, "metal")).toHaveLength(1);
});

test("genres that have artists with songs", async () => {
  expect(await artistGenres(db)).toEqual([
    { genre: "rock", count: 2 },
    { genre: "russian-rock", count: 1 },
    { genre: "metal", count: 1 },
  ]);
});

test("collections: ours, then genres by size; tiny ones are left out", async () => {
  const list = await collectionList(db);
  expect(list.map((item) => [item.id, item.songCount])).toEqual([
    ["campfire", 5],
    ["beginners", 4],
    ["three-chords", 4],
    ["rock", 4],
    ["russian-rock", 3],
  ]);
  expect(list[0]?.artists.map((item) => item.name)).toEqual([
    "Кино",
    "Radiohead",
    "Ёлка",
  ]);
});

test("a collection holds as many songs as its card says", async () => {
  for (const { id, songCount } of await collectionList(db)) {
    const page = await chartPage(db, {
      chart: "all",
      filters: { collection: id satisfies CollectionId },
    });
    expect([id, page.items.length]).toEqual([id, songCount]);
  }
});
