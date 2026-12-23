import { lyrics, parse } from "@chordtune/chord-sheet";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, artist, song } from "../db/schema";
import type { SearchIndex } from "../search";
import { syncArtist } from "../search/documents";
import {
  type ArtistSources,
  type DeezerCandidate,
  type Wiki,
  WIKI_LANGS,
  type WikiLang,
  type WikiSummary,
} from "./artist-sources";
import { type ArrangementListItem, itemsById } from "./catalog";
import { type Genre, isRussian, withRussianRock } from "./genres";

/** Songs read to tell the artist's language. */
const LANGUAGE_SONGS = 3;
/** Fewer fans, and an artist of the same name is as likely someone else. */
const MIN_FANS = 1000;

async function singsRussian(db: Database, artistId: string) {
  const rows = await db
    .select({ content: arrangement.content })
    .from(arrangement)
    .innerJoin(song, eq(song.id, arrangement.songId))
    .where(eq(song.artistId, artistId))
    .limit(LANGUAGE_SONGS);
  return isRussian(rows.map((row) => lyrics(parse(row.content).doc)).join(" "));
}

/** Genres from Wikidata, else from the albums on Deezer; null when Deezer did not answer. */
async function findGenres(
  db: Database,
  sources: ArtistSources,
  artistId: string,
  named: Genre[],
  deezerId: number | null,
): Promise<Genre[] | null> {
  let genres = named;
  if (genres.length === 0 && deezerId !== null) {
    try {
      genres = await sources.getDeezerGenres(deezerId);
    } catch (error) {
      console.error(`Deezer genres of ${deezerId} failed`, error);
      return null;
    }
  }
  return withRussianRock(genres, await singsRussian(db, artistId));
}

/** The artist on Deezer: the one Wikidata names, else a well-known one of exactly this name. */
async function findDeezer(
  db: Database,
  sources: ArtistSources,
  name: string,
  known: number | null,
) {
  try {
    const match = known
      ? null
      : pickDeezerMatch(name, await sources.searchDeezer(name));
    const deezerId =
      known ?? (match && match.fans >= MIN_FANS ? match.deezerId : null);
    if (
      deezerId === null ||
      (await db.$count(artist, eq(artist.deezerId, deezerId))) > 0
    ) {
      return null;
    }
    return await sources.getDeezerArtist(deezerId);
  } catch (error) {
    console.error(`Deezer failed for ${name}`, error);
    return null;
  }
}

/**
 * Fills in what the sources know about the artist: Wikipedia summaries, a Deezer picture when
 * nobody chose one, and genres. Runs after the save that created the artist; a failure is logged
 * and leaves `enrichedAt` or `genres` empty, so the next start retries.
 */
export async function enrichArtist(
  db: Database,
  search: SearchIndex,
  sources: ArtistSources,
  artistId: string,
): Promise<boolean> {
  try {
    const row = await db.query.artist.findFirst({ where: { id: artistId } });
    if (!row) {
      return true;
    }
    // Artists from before genres were linked already, maybe by hand.
    const isNew = row.enrichedAt === null;
    const wikidataId = isNew
      ? await sources.findWikidata({ deezerId: row.deezerId, name: row.name })
      : row.wikidataId;
    const wiki =
      isNew && wikidataId ? await sources.getWiki(wikidataId) : row.wiki;
    const facts = wikidataId
      ? await sources.getFacts(wikidataId)
      : { genres: [], deezerId: null };
    const deezer =
      isNew && row.deezerId === null
        ? await findDeezer(db, sources, row.name, facts.deezerId)
        : null;
    const genres = await findGenres(
      db,
      sources,
      artistId,
      facts.genres,
      deezer?.deezerId ?? row.deezerId,
    );
    // An admin may change the artist while the lookups are in flight; these are no longer null
    // then, so the stale result does not overwrite the choice.
    const [saved] = await db
      .update(artist)
      .set({
        genres,
        ...(isNew && { wikidataId, wiki, enrichedAt: new Date() }),
        ...(deezer && {
          deezerId: deezer.deezerId,
          pictureUrl: deezer.pictureUrl,
          pictureSmallUrl: deezer.pictureSmallUrl,
        }),
      })
      .where(
        and(
          eq(artist.id, artistId),
          isNull(isNew ? artist.enrichedAt : artist.genres),
        ),
      )
      .returning({ id: artist.id });
    if (saved && deezer) {
      await syncArtist(db, search, artistId);
    }
    return genres !== null;
  } catch (error) {
    console.error(`Enriching artist ${artistId} failed`, error);
    return false;
  }
}

/** Wikimedia asks for a gentle pace. */
const PAUSE_MS = 2000;
const MAX_FAILURES = 3;

/** Asks about the artists nobody asked about yet. Runs beside the server on every start. */
export async function backfillArtists(
  db: Database,
  search: SearchIndex,
  sources: ArtistSources,
  pauseMs = PAUSE_MS,
) {
  const rows = await db
    .select({ id: artist.id })
    .from(artist)
    .where(or(isNull(artist.genres), isNull(artist.enrichedAt)));
  let failures = 0;
  for (const { id } of rows) {
    failures = (await enrichArtist(db, search, sources, id)) ? 0 : failures + 1;
    // The source is down or tired of us; the next start goes on from here.
    if (failures === MAX_FAILURES) {
      return;
    }
    await Bun.sleep(pauseMs);
  }
}

const TOP_SONGS = 50;

/** The summary in the reader's language, else in the other one. */
export function pickWiki(wiki: Wiki | null, locale: WikiLang) {
  const lang = wiki?.[locale]
    ? locale
    : WIKI_LANGS.find((other) => wiki?.[other]);
  const summary: WikiSummary | undefined = lang ? wiki?.[lang] : undefined;
  return lang && summary ? { lang, ...summary } : null;
}

/** The artist page: profile and the songs with a published arrangement, most viewed first. */
export async function artistPage(db: Database, slug: string, locale: WikiLang) {
  const row = await db.query.artist.findFirst({ where: { slug } });
  if (!row) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
  const views = sql<number>`sum(${arrangement.viewCount})::int`;
  const likes = sql<number>`sum(${arrangement.likeCount})::int`;
  const songs = await db
    .select({
      views,
      likes,
      // The one the song's page opens; the order is that of `arrangements.bySlug`.
      shownId: sql<string>`(array_agg(${arrangement.id} order by ${arrangement.likeCount} desc, ${arrangement.saveCount} desc, ${arrangement.createdAt} desc, ${arrangement.id} desc))[1]`,
    })
    .from(song)
    .innerJoin(
      arrangement,
      and(eq(arrangement.songId, song.id), eq(arrangement.status, "published")),
    )
    .where(eq(song.artistId, row.id))
    .groupBy(song.id)
    .orderBy(desc(views), desc(likes), asc(song.title));

  const shown = new Map(
    (
      await itemsById(
        db,
        songs.slice(0, TOP_SONGS).map((item) => item.shownId),
      )
    ).map((item) => [item.id, item]),
  );
  // Counted over every arrangement of the song, unlike the item's own numbers.
  const top = songs.flatMap(({ shownId, ...item }): ArrangementListItem[] => {
    const found = shown.get(shownId);
    return found ? [{ ...found, views: item.views, likes: item.likes }] : [];
  });
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    deezerId: row.deezerId,
    wikidataId: row.wikidataId,
    pictureUrl: row.pictureUrl,
    pictureSmallUrl: row.pictureSmallUrl,
    wiki: pickWiki(row.wiki, locale),
    genres: row.genres ?? [],
    songCount: songs.length,
    top,
  };
}

/** Deezer artists for a query; ones already linked to our artists are found among ours instead. */
export async function deezerCandidates(
  db: Database,
  sources: ArtistSources,
  q: string,
  { includeLinked = false }: { includeLinked?: boolean } = {},
) {
  const candidates = await sources.searchDeezer(q);
  if (includeLinked || candidates.length === 0) {
    return candidates;
  }
  const linked = await db
    .select({ deezerId: artist.deezerId })
    .from(artist)
    .where(
      inArray(
        artist.deezerId,
        candidates.map((candidate) => candidate.deezerId),
      ),
    );
  const taken = new Set(linked.map((row) => row.deezerId));
  return candidates.filter((candidate) => !taken.has(candidate.deezerId));
}

/** An admin's fix of an artist's links; both sources are fetched again right away. */
export async function relinkArtist(
  db: Database,
  search: SearchIndex,
  sources: ArtistSources,
  {
    id,
    deezerId,
    wikidataId,
    genres,
  }: {
    id: string;
    deezerId: number | null;
    wikidataId: string | null;
    /** The admin's own choice; else new links bring new genres. */
    genres?: Genre[];
  },
) {
  const row = await db.query.artist.findFirst({ where: { id } });
  if (!row) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Artist not found" });
  }
  if (deezerId !== null) {
    const [other] = await db
      .select({ name: artist.name })
      .from(artist)
      .where(and(eq(artist.deezerId, deezerId), ne(artist.id, id)));
    if (other) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `Already linked to ${other.name}`,
      });
    }
  }
  const deezer =
    deezerId === null ? null : await sources.getDeezerArtist(deezerId);
  if (deezerId !== null && !deezer) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Deezer artist not found",
    });
  }
  const wiki = wikidataId ? await sources.getWiki(wikidataId) : null;
  if (!genres && (wikidataId !== row.wikidataId || deezerId !== row.deezerId)) {
    const facts = wikidataId ? await sources.getFacts(wikidataId) : null;
    genres =
      (await findGenres(db, sources, id, facts?.genres ?? [], deezerId)) ??
      undefined;
  }
  // The name and slug stay, so links to the artist keep working.
  await db
    .update(artist)
    .set({
      deezerId,
      pictureUrl: deezer?.pictureUrl ?? null,
      pictureSmallUrl: deezer?.pictureSmallUrl ?? null,
      wikidataId,
      wiki,
      genres: genres ?? row.genres,
      enrichedAt: new Date(),
    })
    .where(eq(artist.id, id));
  await syncArtist(db, search, id);
}

/** For linking existing artists without asking anyone: only an exact name counts. */
export function pickDeezerMatch(name: string, candidates: DeezerCandidate[]) {
  const wanted = name.trim().toLowerCase();
  const exact = candidates.filter(
    (candidate) => candidate.name.toLowerCase() === wanted,
  );
  return exact.reduce<DeezerCandidate | null>(
    (best, candidate) =>
      !best || candidate.fans > best.fans ? candidate : best,
    null,
  );
}
