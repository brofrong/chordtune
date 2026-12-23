import { beforeEach, describe, expect, test } from "bun:test";

import { TRPCError } from "@trpc/server";

import type { Database } from "../db";
import {
  arrangement,
  arrangementSave,
  artist,
  song,
  transcription,
} from "../db/schema";
import { noopSearch, type SearchIndex } from "../search";
import { reindexAll } from "../search/documents";
import { createTestDb, createUser } from "../test/db";
import {
  findBySlug,
  findPreferred,
  findView,
  myArrangements,
  savedIndex,
  versionsOf,
} from "./arrangements";
import { artistPage } from "./artist-profile";
import { chartPage } from "./catalog";
import {
  deleteArrangement,
  deletePrivateArrangements,
} from "./delete-arrangement";
import { profileArrangements } from "./profile";
import { type ArrangementInput, saveArrangement } from "./save-arrangement";
import { recordView, setLike, setSave } from "./social";

const base: ArrangementInput = {
  artist: { name: "Кино" },
  song: { title: "Группа крови" },
  content: "${Am}Тёплое место",
  rhythms: [],
  capo: null,
  tempo: null,
  key: null,
  notes: "",
  tuning: "standard",
  voicings: {},
  zenMode: null,
};
const ADDRESS = { artistSlug: "kino", songSlug: "gruppa-krovi" };

/** Remembers what the index would hold. */
function memorySearch() {
  const artists = new Map<string, number>();
  const arrangements = new Set<string>();
  const search: SearchIndex = {
    ...noopSearch,
    upsertArtist: async (doc) => void artists.set(doc.id, doc.songCount),
    deleteArtist: async (id) => void artists.delete(id),
    upsertArrangement: async (doc) => void arrangements.add(doc.id),
    deleteArrangement: async (id) => void arrangements.delete(id),
    replaceAll: async (all) => {
      artists.clear();
      all.forEach((doc) => artists.set(doc.id, doc.songCount));
    },
  };
  return { search, artists, arrangements };
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "OK",
    (error: unknown) => (error instanceof TRPCError ? error.code : "?"),
  );

let db: Database;
let author: string;
let reader: string;
let index: ReturnType<typeof memorySearch>;

beforeEach(async () => {
  db = await createTestDb();
  author = await createUser(db, "author");
  reader = await createUser(db, "reader");
  index = memorySearch();
});

const save = async (
  authorId: string,
  patch: Partial<ArrangementInput> = {},
  arrangementId?: string,
) =>
  (
    await saveArrangement(db, index.search, {
      authorId,
      input: { ...base, ...patch },
      arrangementId,
    })
  ).id;
const copy = (patch: Partial<ArrangementInput> = {}) =>
  save(reader, { status: "draft", ...patch });

describe("a private copy", () => {
  test("opens at the song's address for its author, for others the original does", async () => {
    const original = await save(author);
    const mine = await copy();
    const at = async (viewer?: string, version?: string) =>
      (await findBySlug(db, { ...ADDRESS, version }, viewer)).id;
    expect(await at(reader)).toBe(mine);
    expect(await at(author)).toBe(original);
    expect(await at()).toBe(original);
    expect(await at(reader, original)).toBe(original);
    expect((await findPreferred(db, original, reader)).id).toBe(mine);
    expect((await findPreferred(db, original, undefined)).id).toBe(original);
  });

  test("is nowhere for others and in the library of its author", async () => {
    const original = await save(author);
    const mine = await copy();
    expect(await code(findView(db, mine, author))).toBe("NOT_FOUND");
    expect(
      await code(findBySlug(db, { ...ADDRESS, version: mine }, author)),
    ).toBe("NOT_FOUND");
    expect(await versionsOf(db, original, author)).toEqual([]);
    expect(await versionsOf(db, mine, author)).toEqual([]);
    expect([...index.arrangements]).toEqual([original]);
    const { items } = await chartPage(db, { chart: "new" });
    expect(items.map((item) => item.id)).toEqual([original]);
    expect((await artistPage(db, "kino", "ru")).top).toHaveLength(1);
    const { items: shown } = await profileArrangements(db, { userId: reader });
    expect(shown).toEqual([]);
    expect(await myArrangements(db, reader)).toMatchObject([
      { id: mine, status: "draft" },
    ]);
  });

  test("a song nobody published keeps its artist out of search", async () => {
    await copy();
    expect(index.artists.size).toBe(0);
    await reindexAll(db, index.search);
    expect(index.artists.size).toBe(0);
    expect(await code(findBySlug(db, ADDRESS, undefined))).toBe("NOT_FOUND");
  });

  test("published, it is for everyone; an app without the choice changes nothing", async () => {
    await save(author);
    const mine = await copy();
    await save(reader, {}, mine);
    expect(index.arrangements.has(mine)).toBe(false);
    await save(reader, { status: "published" }, mine);
    expect(index.arrangements.has(mine)).toBe(true);
    expect((await findView(db, mine, author)).id).toBe(mine);
    await save(reader, { status: "draft" }, mine);
    expect(index.arrangements.has(mine)).toBe(false);
  });

  test("goes without the instruments of somebody else's recording", async () => {
    const [job] = await db
      .insert(transcription)
      .values({ userId: author, title: "Группа крови" })
      .returning();
    const recording = {
      youtubeId: "6i7zxpbOcaI",
      transcriptionId: job?.id ?? "",
      barStarts: [0, 2],
    };
    const original = await save(author, { recording });
    const mine = await copy({ recording });
    expect((await findView(db, original, author)).recording).toEqual(recording);
    expect((await findView(db, mine, reader)).recording).toEqual({
      ...recording,
      transcriptionId: null,
    });
  });

  test("cannot be liked, saved or viewed by others", async () => {
    const mine = await copy();
    expect(await code(setLike(db, author, mine, true))).toBe("NOT_FOUND");
    expect(await code(setSave(db, author, mine, true))).toBe("NOT_FOUND");
    expect(await code(recordView(db, mine, "device:1"))).toBe("NOT_FOUND");
    expect(await code(setSave(db, reader, mine, true))).toBe("OK");
  });

  test("a save of a song that went private can be taken back", async () => {
    const id = await save(author);
    await setSave(db, reader, id, true);
    await save(author, { status: "draft" }, id);
    expect(await code(setSave(db, reader, id, false))).toBe("OK");
  });
});

test("other arrangements of a song come with their authors, the best liked first", async () => {
  const first = await save(author);
  const second = await save(author);
  const mine = await copy();
  await setLike(db, reader, first, true);
  expect(await versionsOf(db, mine, reader)).toEqual([
    {
      id: first,
      author: "author",
      likes: 1,
      status: "published",
      yours: false,
    },
    {
      id: second,
      author: "author",
      likes: 0,
      status: "published",
      yours: false,
    },
  ]);
  expect((await findView(db, first, reader)).versions).toEqual({
    yours: mine,
    others: 2,
  });
  expect((await findView(db, first, undefined)).versions).toEqual({
    yours: null,
    others: 1,
  });
});

describe("deleting", () => {
  const remove = (id: string, authorId: string) =>
    deleteArrangement(db, index.search, { id, authorId });

  test("only the author can", async () => {
    const id = await save(author);
    expect(await code(remove(id, reader))).toBe("FORBIDDEN");
    expect(await code(remove("nothing", author))).toBe("NOT_FOUND");
    expect(await db.$count(arrangement)).toBe(1);
  });

  test("takes the last arrangement with its song, artist and search documents", async () => {
    const id = await save(author);
    await setSave(db, reader, id, true);
    await remove(id, author);
    expect(await db.$count(song)).toBe(0);
    expect(await db.$count(artist)).toBe(0);
    expect(await db.$count(arrangementSave)).toBe(0);
    // The device drops its copy of what is not in this list.
    expect(await savedIndex(db, reader)).toEqual([]);
    expect(index.arrangements.size).toBe(0);
    expect(index.artists.size).toBe(0);
  });

  test("leaves the song to others, and the artist to other songs", async () => {
    const original = await save(author);
    const mine = await copy();
    await remove(original, author);
    expect(await db.$count(song)).toBe(1);
    expect(index.artists.size).toBe(0);
    const other = await save(author, { song: { title: "Кукушка" } });
    await remove(mine, reader);
    expect(await db.$count(song)).toBe(1);
    expect([...index.artists.values()]).toEqual([1]);
    expect([...index.arrangements]).toEqual([other]);
  });

  test("the transcription stays and can be saved again", async () => {
    const id = await save(author);
    await db
      .insert(transcription)
      .values({ userId: author, title: "Кино", arrangementId: id });
    await remove(id, author);
    expect(await db.select().from(transcription)).toMatchObject([
      { title: "Кино", arrangementId: null },
    ]);
  });

  test("with an account goes only what nobody else could see", async () => {
    await copy();
    const open = await save(reader);
    await deletePrivateArrangements(db, index.search, reader);
    expect(await db.select().from(arrangement)).toMatchObject([{ id: open }]);
  });
});

test("a renamed song leaves no empty one behind", async () => {
  const id = await save(author);
  await save(author, { artist: { name: "КиНо и друзья" } }, id);
  expect(await db.select().from(artist)).toMatchObject([
    { name: "КиНо и друзья" },
  ]);
  expect(await db.$count(song)).toBe(1);
  expect(index.artists.size).toBe(1);
});
