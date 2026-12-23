import { beforeAll, describe, expect, test } from "bun:test";

import type { SongPart } from "@chordtune/chord-sheet";
import { eq } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, arrangementPlay } from "../db/schema";
import { noopSearch } from "../search";
import { createTestDb, createUser } from "../test/db";
import { savedIndex } from "./arrangements";
import {
  type CatalogFilters,
  chartPage,
  chordQuery,
  chordSpellingsOf,
  itemsById,
  recentlyPlayed,
  songsWithChords,
} from "./catalog";
import { saveArrangement } from "./save-arrangement";
import { addPlays, recordView, setLike, setSave } from "./social";

const NOW = new Date("2026-12-23T12:00:00Z");
const DRUMS: SongPart = {
  id: "drums-1",
  name: "Ударные",
  instrument: "drums",
  program: 0,
  strings: [],
  capo: 0,
  volume: 1,
  pan: 0,
  preset: null,
  source: "bd.4",
};

let db: Database;
const ids: Record<string, string> = {};

async function add(
  artist: string,
  title: string,
  chords: string,
  { views = 0, day = 1, parts = [] as SongPart[] } = {},
) {
  const saved = await saveArrangement(db, noopSearch, {
    authorId: "alice",
    input: {
      artist: { name: artist },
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
      parts,
    },
  });
  await db
    .update(arrangement)
    .set({
      viewCount: views,
      createdAt: new Date(Date.UTC(2026, 9, day)),
    })
    .where(eq(arrangement.id, saved.id));
  return saved.id;
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, "alice");
  await createUser(db, "bob");
  ids.hit = await add("Кино", "Хит", "Am C G Em", { views: 90, day: 1 });
  ids.barre = await add("Кино", "Баррэ", "Bm F# A#", { views: 50, day: 2 });
  ids.band = await add("LUMEN", "Группа", "Am F C G", {
    views: 10,
    day: 3,
    parts: [DRUMS],
  });
  ids.fresh = await add("LUMEN", "Новая", "Am C", { views: 0, day: 4 });
  const draft = await add("LUMEN", "Черновик", "Am", { views: 999, day: 5 });
  await db
    .update(arrangement)
    .set({ status: "draft" })
    .where(eq(arrangement.id, draft));
});

const titles = async (page: ReturnType<typeof chartPage>) =>
  (await page).items.map((item) => item.title);

describe("chartPage", () => {
  test("all time by views, new by date; drafts are never listed", async () => {
    expect(await titles(chartPage(db, { chart: "all" }))).toEqual([
      "Хит",
      "Баррэ",
      "Группа",
      "Новая",
    ]);
    expect(await titles(chartPage(db, { chart: "new" }))).toEqual([
      "Новая",
      "Группа",
      "Баррэ",
      "Хит",
    ]);
  });

  test("pages do not overlap and end", async () => {
    const first = await chartPage(db, { chart: "all", limit: 3 });
    expect(first.items).toHaveLength(3);
    expect(first.next).toBe(3);
    const second = await chartPage(db, {
      chart: "all",
      limit: 3,
      offset: first.next ?? 0,
    });
    expect(second.items.map((item) => item.title)).toEqual(["Новая"]);
    expect(second.next).toBeNull();
  });

  test("items say what the song has without its text", async () => {
    const { items } = await chartPage(db, { chart: "all" });
    expect(items[2]).toEqual({
      id: ids.band as string,
      artist: "LUMEN",
      artistSlug: "lumen",
      artistPictureSmallUrl: null,
      title: "Группа",
      songSlug: "gruppa",
      views: 10,
      likes: 0,
      chords: ["Am", "F", "C", "G"],
      level: 2,
      tabs: false,
      instruments: ["drums"],
    });
  });

  test("the week: recent views and plays first, then the all-time order", async () => {
    await db
      .transaction(async (tx) => {
        const scoped = tx as unknown as Database;
        // Two viewers this week, one long ago.
        await recordView(scoped, ids.fresh as string, "device:1", "2026-12-20");
        await recordView(scoped, ids.fresh as string, "device:2", "2026-12-21");
        await recordView(scoped, ids.barre as string, "device:1", "2026-11-01");
        // One player outweighs two views.
        await addPlays(scoped, "bob", ids.band as string, 5);
        await tx.update(arrangementPlay).set({ lastPlayedAt: NOW });
        expect(
          await titles(chartPage(scoped, { chart: "week", now: NOW })),
        ).toEqual(["Группа", "Новая", "Хит", "Баррэ"]);
        const month = new Date("2027-01-30T00:00:00Z");
        expect(
          await titles(chartPage(scoped, { chart: "week", now: month })),
        ).toEqual(["Хит", "Баррэ", "Группа", "Новая"]);
        tx.rollback();
      })
      .catch((error: Error) => {
        if (!/rollback/i.test(error.message)) {
          throw error;
        }
      });
  });

  test("filters", async () => {
    const only = (filters: CatalogFilters) =>
      titles(chartPage(db, { chart: "all", filters }));
    expect(await only({ easy: true })).toEqual(["Хит", "Новая"]);
    expect(await only({ noBarre: true })).toEqual(["Хит", "Новая"]);
    expect(await only({ tabs: true })).toEqual(["Группа"]);
    expect(await only({ chords: ["Am", "C", "G", "F"] })).toEqual([
      "Группа",
      "Новая",
    ]);
    // Written with A#, known as Bb.
    expect(await only({ chords: ["Hm", "Gb", "Bb"] })).toEqual(["Баррэ"]);
    expect(await only({ chords: [] })).toEqual([]);
  });

  test("a song with two arrangements is listed once, by the one its page opens", async () => {
    await db
      .transaction(async (tx) => {
        const scoped = tx as unknown as Database;
        const [old] = await tx
          .select()
          .from(arrangement)
          .where(eq(arrangement.id, ids.hit as string));
        const [copy] = await tx
          .insert(arrangement)
          .values({ ...old!, id: "copy", viewCount: 1, createdAt: NOW })
          .returning();
        const shown = async () => {
          const { items } = await chartPage(scoped, { chart: "new" });
          return items.flatMap((item) => (item.title === "Хит" ? item.id : []));
        };
        expect(await shown()).toEqual([copy!.id]);
        // The page opens the best liked one, however old.
        await setLike(scoped, "bob", ids.hit as string, true);
        expect(await shown()).toEqual([ids.hit as string]);
        tx.rollback();
      })
      .catch((error: Error) => {
        if (!/rollback/i.test(error.message)) {
          throw error;
        }
      });
  });
});

describe("chords", () => {
  test("a query is chords only when all of it is", () => {
    expect(chordQuery("Am F C G")).toEqual(["Am", "F", "C", "G"]);
    expect(chordQuery("am, f, hm7")).toEqual(["Am", "F", "Bm7"]);
    expect(chordQuery("Ам С Е")).toEqual(["Am", "C", "E"]);
    expect(chordQuery("Am - F - Am")).toEqual(["Am", "F"]);
    expect(chordQuery("Am")).toBeNull();
    expect(chordQuery("a day in the life")).toBeNull();
    expect(chordQuery("ае кошка")).toBeNull();
  });

  test("both names of a black key", () => {
    expect(chordSpellingsOf(["Bbm", "F#/A#", "C"]).sort()).toEqual(
      ["Bbm", "A#m", "F#/A#", "F#/Bb", "Gb/A#", "Gb/Bb", "C"].sort(),
    );
  });

  test("songs that use more of the chords come first", async () => {
    const page = await songsWithChords(db, {
      chords: ["Am", "F", "C", "G"],
    });
    expect(page.items.map((item) => item.title)).toEqual(["Группа", "Новая"]);
  });
});

test("itemsById keeps the order of the hits and applies filters", async () => {
  const hits = [ids.fresh, "gone", ids.barre, ids.hit] as string[];
  expect((await itemsById(db, hits)).map((item) => item.title)).toEqual([
    "Новая",
    "Баррэ",
    "Хит",
  ]);
  expect(
    (await itemsById(db, hits, { easy: true })).map((item) => item.title),
  ).toEqual(["Новая", "Хит"]);
});

test("the songs of one artist, by title", async () => {
  const kino = await db.query.artist.findFirst({ where: { slug: "kino" } });
  expect(
    await titles(
      chartPage(db, { chart: "title", filters: { artistId: kino?.id } }),
    ),
  ).toEqual(["Баррэ", "Хит"]);
});

test("recentlyPlayed: mine, the last one first", async () => {
  await addPlays(db, "bob", ids.hit as string, 1);
  await Bun.sleep(5);
  await addPlays(db, "bob", ids.fresh as string, 1);
  await addPlays(db, "alice", ids.barre as string, 1);
  expect((await recentlyPlayed(db, "bob")).map((item) => item.title)).toEqual([
    "Новая",
    "Хит",
  ]);
});

test("savedIndex changes when the song does, not when it is viewed or liked", async () => {
  await setSave(db, "bob", ids.hit as string, true);
  const [before] = await savedIndex(db, "bob");
  await Bun.sleep(5);
  await recordView(db, ids.hit as string, "device:9");
  expect(await savedIndex(db, "bob")).toEqual([before!]);
});
