import { beforeEach, describe, expect, test } from "bun:test";

import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, artist } from "../db/schema";
import { noopSearch } from "../search";
import { createTestDb, createUser } from "../test/db";
import {
  artistPage,
  backfillArtists,
  deezerCandidates,
  enrichArtist,
  pickDeezerMatch,
  pickWiki,
  relinkArtist,
} from "./artist-profile";
import {
  type ArtistSources,
  noArtistSources,
  type Wiki,
} from "./artist-sources";
import { saveArrangement } from "./save-arrangement";

const WIKI: Wiki = {
  ru: {
    title: "Кино (группа)",
    description: "советская рок-группа",
    extract: "«Кино» — …",
  },
};

let db: Database;

beforeEach(async () => {
  db = await createTestDb();
});

async function insertArtist(values: Partial<typeof artist.$inferInsert> = {}) {
  const [row] = await db
    .insert(artist)
    .values({ name: "Кино", slug: "kino", ...values })
    .returning();
  if (!row) throw new Error("not inserted");
  return row;
}

describe("enrichArtist", () => {
  test("stores the Wikidata entity and the summaries", async () => {
    const asked: unknown[] = [];
    const sources: ArtistSources = {
      ...noArtistSources,
      findWikidata: async (input) => {
        asked.push(input);
        return "Q650555";
      },
      getWiki: async () => WIKI,
    };
    const row = await insertArtist({ deezerId: 4505880 });
    await enrichArtist(db, noopSearch, sources, row.id);
    const [after] = await db.select().from(artist);
    expect(asked).toEqual([{ deezerId: 4505880, name: "Кино" }]);
    expect(after).toMatchObject({ wikidataId: "Q650555", wiki: WIKI });
    expect(after?.enrichedAt).toBeInstanceOf(Date);
  });

  test("nothing found still counts as asked", async () => {
    const row = await insertArtist();
    await enrichArtist(db, noopSearch, noArtistSources, row.id);
    const [after] = await db.select().from(artist);
    expect(after).toMatchObject({ wikidataId: null, wiki: null });
    expect(after?.enrichedAt).toBeInstanceOf(Date);
  });

  test("a failure leaves the artist to be asked again", async () => {
    const row = await insertArtist();
    const sources: ArtistSources = {
      ...noArtistSources,
      findWikidata: async () => {
        throw new Error("Wikidata is down");
      },
    };
    await enrichArtist(db, noopSearch, sources, row.id);
    const [after] = await db.select().from(artist);
    expect(after?.enrichedAt).toBeNull();
  });

  test("an admin relink that lands while enriching is not overwritten", async () => {
    const row = await insertArtist();
    const relinkedWiki: Wiki = {
      ru: { title: "Relinked", description: "from the admin", extract: "…" },
    };
    const sources: ArtistSources = {
      ...noArtistSources,
      findWikidata: async () => {
        // An admin relink lands while this (now stale) lookup is still in flight.
        await db
          .update(artist)
          .set({
            wikidataId: "Q999",
            wiki: relinkedWiki,
            enrichedAt: new Date(),
          })
          .where(eq(artist.id, row.id));
        return "Q650555";
      },
      getWiki: async () => WIKI,
    };
    await enrichArtist(db, noopSearch, sources, row.id);
    const [after] = await db.select().from(artist);
    expect(after).toMatchObject({ wikidataId: "Q999", wiki: relinkedWiki });
  });
});

async function addSong(
  authorId: string,
  title: string,
  counts: { views: number; likes: number },
) {
  const saved = await saveArrangement(db, noopSearch, {
    authorId,
    input: {
      artist: { name: "Кино" },
      song: { title },
      content: "${Am}la",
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
    .set({ viewCount: counts.views, likeCount: counts.likes })
    .where(eq(arrangement.id, saved.id));
  return saved.id;
}

describe("genres and the picture", () => {
  const found = {
    deezerId: 1293,
    name: "Кино",
    pictureUrl: "https://x/1000.jpg",
    pictureSmallUrl: "https://x/250.jpg",
  };
  const sources: ArtistSources = {
    ...noArtistSources,
    findWikidata: async () => "Q1",
    getWiki: async () => WIKI,
    getFacts: async () => ({ genres: ["punk"], deezerId: 1293 }),
    getDeezerArtist: async () => found,
  };
  const kino = async () => {
    const [row] = await db.select().from(artist);
    if (!row) throw new Error("no artist");
    return row;
  };

  test("come from Wikidata; rock sung in Russian is Russian rock", async () => {
    const author = await createUser(db, "author");
    const id = await addSong(author, "Звезда", { views: 0, likes: 0 });
    await db
      .update(arrangement)
      .set({ content: "${Am}Белый снег, серый лёд" })
      .where(eq(arrangement.id, id));
    await enrichArtist(db, noopSearch, sources, (await kino()).id);
    expect(await kino()).toMatchObject({
      ...found,
      genres: ["russian-rock", "punk"],
    });
  });

  test("a picture an author chose stays", async () => {
    const row = await insertArtist({ deezerId: 7, pictureUrl: "https://x/my" });
    await enrichArtist(db, noopSearch, sources, row.id);
    expect(await kino()).toMatchObject({
      deezerId: 7,
      pictureUrl: "https://x/my",
    });
  });

  test("without Wikidata: a well-known namesake on Deezer and its albums", async () => {
    const row = await insertArtist();
    const candidate = { ...found, fans: 5000 };
    const deezerOnly: ArtistSources = {
      ...noArtistSources,
      searchDeezer: async () => [candidate],
      getDeezerArtist: async () => found,
      getDeezerGenres: async () => ["folk"],
    };
    await enrichArtist(db, noopSearch, deezerOnly, row.id);
    expect(await kino()).toMatchObject({ deezerId: 1293, genres: ["folk"] });
  });

  test("a namesake nobody listens to is not taken", async () => {
    const row = await insertArtist();
    await enrichArtist(
      db,
      noopSearch,
      {
        ...sources,
        findWikidata: async () => null,
        searchDeezer: async () => [{ ...found, fans: 3 }],
      },
      row.id,
    );
    expect(await kino()).toMatchObject({ deezerId: null, genres: [] });
  });

  test("an artist from before genres gets them alone", async () => {
    await insertArtist({ wikidataId: "Q9", enrichedAt: new Date(), wiki: {} });
    await backfillArtists(db, noopSearch, sources, 0);
    expect(await kino()).toMatchObject({
      wikidataId: "Q9",
      wiki: {},
      deezerId: null,
      genres: ["punk"],
    });
  });

  test("the backfill gives up on a source that is down", async () => {
    for (const slug of ["a", "b", "c", "d", "e"]) {
      await insertArtist({ name: slug, slug });
    }
    let asked = 0;
    const down: ArtistSources = {
      ...noArtistSources,
      findWikidata: async () => {
        asked++;
        throw new Error("429");
      },
    };
    await backfillArtists(db, noopSearch, down, 0);
    expect(asked).toBe(3);
  });

  test("an admin's genres stay until a link changes", async () => {
    const row = await insertArtist({ wikidataId: "Q1", genres: ["pop"] });
    const same = { id: row.id, deezerId: null, wikidataId: "Q1" };
    await relinkArtist(db, noopSearch, sources, { ...same, genres: ["bard"] });
    expect((await kino()).genres).toEqual(["bard"]);
    await relinkArtist(db, noopSearch, sources, same);
    expect((await kino()).genres).toEqual(["bard"]);
    await relinkArtist(db, noopSearch, sources, { ...same, wikidataId: "Q2" });
    expect((await kino()).genres).toEqual(["punk"]);
  });
});

describe("artistPage", () => {
  test("orders songs by the views of all their published arrangements, then by likes", async () => {
    const author = await createUser(db, "author");
    await addSong(author, "Звезда", { views: 5, likes: 0 });
    const liked = await addSong(author, "Кукушка", { views: 3, likes: 1 });
    const latest = await addSong(author, "Кукушка", { views: 4, likes: 0 });
    await addSong(author, "Пачка сигарет", { views: 5, likes: 2 });
    // The best liked arrangement of «Кукушка» is the one its page shows, not the newest.
    await db
      .update(arrangement)
      .set({ createdAt: new Date(Date.now() + 60_000) })
      .where(eq(arrangement.id, latest));

    const page = await artistPage(db, "kino", "ru");
    expect(page.songCount).toBe(3);
    expect(
      page.top.map((item) => [item.title, item.views, item.likes]),
    ).toEqual([
      ["Кукушка", 7, 1],
      ["Пачка сигарет", 5, 2],
      ["Звезда", 5, 0],
    ]);
    expect(page.top[0]).toMatchObject({
      id: liked,
      artist: "Кино",
      artistSlug: "kino",
      songSlug: "kukushka",
    });
  });

  test("songs with drafts only are left out", async () => {
    const author = await createUser(db, "author");
    const draft = await addSong(author, "Звезда", { views: 9, likes: 9 });
    await db
      .update(arrangement)
      .set({ status: "draft" })
      .where(eq(arrangement.id, draft));
    const page = await artistPage(db, "kino", "ru");
    expect(page.top).toEqual([]);
    expect(page.songCount).toBe(0);
  });

  test("an unknown slug is NOT_FOUND", async () => {
    const error = await artistPage(db, "nobody", "ru").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("NOT_FOUND");
  });
});

describe("pickWiki", () => {
  const en = {
    title: "Kino (band)",
    description: "Soviet rock band",
    extract: "Kino is …",
  };
  test("the locale first, else the other language, else nothing", () => {
    expect(pickWiki({ ...WIKI, en }, "en")).toEqual({ lang: "en", ...en });
    expect(pickWiki(WIKI, "en")).toEqual({ lang: "ru", ...WIKI.ru! });
    expect(pickWiki({}, "ru")).toBeNull();
    expect(pickWiki(null, "ru")).toBeNull();
  });
});

describe("deezerCandidates", () => {
  const sources: ArtistSources = {
    ...noArtistSources,
    searchDeezer: async () => [
      { deezerId: 4505880, name: "Кино", pictureSmallUrl: null, fans: 322981 },
      { deezerId: 103841652, name: "Kino", pictureSmallUrl: null, fans: 31 },
    ],
  };

  test("leaves out Deezer artists we already have", async () => {
    await insertArtist({ deezerId: 4505880 });
    expect(
      (await deezerCandidates(db, sources, "кино")).map((c) => c.deezerId),
    ).toEqual([103841652]);
  });

  test("keeps them for an admin relinking", async () => {
    await insertArtist({ deezerId: 4505880 });
    expect(
      await deezerCandidates(db, sources, "кино", { includeLinked: true }),
    ).toHaveLength(2);
  });
});

describe("relinkArtist", () => {
  const sources: ArtistSources = {
    ...noArtistSources,
    getDeezerArtist: async (deezerId) =>
      deezerId === 4505880
        ? {
            deezerId,
            name: "Кино",
            pictureUrl: "https://x/1000.jpg",
            pictureSmallUrl: "https://x/250.jpg",
          }
        : null,
    getWiki: async () => WIKI,
  };

  test("stores the new links and fetches both sources again", async () => {
    const row = await insertArtist({ wikidataId: "Q1", wiki: {} });
    await relinkArtist(db, noopSearch, sources, {
      id: row.id,
      deezerId: 4505880,
      wikidataId: "Q650555",
    });
    const [after] = await db.select().from(artist);
    expect(after).toMatchObject({
      name: "Кино",
      slug: "kino",
      deezerId: 4505880,
      pictureUrl: "https://x/1000.jpg",
      pictureSmallUrl: "https://x/250.jpg",
      wikidataId: "Q650555",
      wiki: WIKI,
    });
  });

  test("null clears a link", async () => {
    const row = await insertArtist({
      deezerId: 4505880,
      pictureUrl: "https://x/1000.jpg",
      wikidataId: "Q650555",
      wiki: WIKI,
    });
    await relinkArtist(db, noopSearch, sources, {
      id: row.id,
      deezerId: null,
      wikidataId: null,
    });
    const [after] = await db.select().from(artist);
    expect(after).toMatchObject({
      deezerId: null,
      pictureUrl: null,
      pictureSmallUrl: null,
      wikidataId: null,
      wiki: null,
    });
  });

  test("a Deezer artist linked to another artist of ours is a CONFLICT naming it", async () => {
    await insertArtist({ name: "Kino", slug: "kino-2", deezerId: 4505880 });
    const row = await insertArtist();
    const error = await relinkArtist(db, noopSearch, sources, {
      id: row.id,
      deezerId: 4505880,
      wikidataId: null,
    }).catch((e: unknown) => e);
    expect((error as TRPCError).code).toBe("CONFLICT");
    expect((error as TRPCError).message).toContain("Kino");
  });

  test("an id Deezer does not know is NOT_FOUND", async () => {
    const row = await insertArtist();
    const error = await relinkArtist(db, noopSearch, sources, {
      id: row.id,
      deezerId: 1,
      wikidataId: null,
    }).catch((e: unknown) => e);
    expect((error as TRPCError).code).toBe("NOT_FOUND");
  });
});

describe("pickDeezerMatch", () => {
  const candidate = (deezerId: number, name: string, fans: number) => ({
    deezerId,
    name,
    fans,
    pictureSmallUrl: null,
  });

  test("the exact name, case-insensitively, with the most fans", () => {
    expect(
      pickDeezerMatch("кино", [
        candidate(1, "группа Кино", 900),
        candidate(2, "Кино", 10),
        candidate(3, "КИНО", 300),
      ])?.deezerId,
    ).toBe(3);
  });

  test("no exact name, no match", () => {
    expect(
      pickDeezerMatch("Кино", [candidate(1, "Черное кино", 5)]),
    ).toBeNull();
  });
});
