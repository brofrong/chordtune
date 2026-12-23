import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, artist, song } from "../db/schema";
import type { WikiLang } from "./artist-sources";
import { listed } from "./catalog";
import {
  type CollectionId,
  COLLECTIONS,
  EDITORIAL,
  inCollection,
} from "./collections";
import { type Genre, GENRES } from "./genres";

export type ArtistListItem = {
  id: string;
  name: string;
  slug: string;
  pictureSmallUrl: string | null;
  songCount: number;
};

export const ARTIST_SORTS = ["popular", "name"] as const;
export type ArtistSort = (typeof ARTIST_SORTS)[number];

export const ARTISTS_PAGE_SIZE = 200;

const songCount = sql<number>`count(*)::int`;
/** Every song counts once: `listed` leaves one arrangement of each. */
const popularity = desc(sql`sum(${arrangement.viewCount})`);

function selectArtists(db: Database, ...where: (SQL | undefined)[]) {
  return db
    .select({
      id: artist.id,
      name: artist.name,
      slug: artist.slug,
      pictureSmallUrl: artist.pictureSmallUrl,
      songCount,
    })
    .from(artist)
    .innerJoin(song, eq(song.artistId, artist.id))
    .innerJoin(arrangement, eq(arrangement.songId, song.id))
    .where(and(listed(db), ...where))
    .groupBy(artist.id)
    .$dynamic();
}

/** Artists with published songs. By name, the reader's own alphabet goes first. */
export async function artistsPage(
  db: Database,
  {
    sort,
    genre,
    locale,
    offset = 0,
    limit = ARTISTS_PAGE_SIZE,
  }: {
    sort: ArtistSort;
    genre?: Genre;
    locale: WikiLang;
    offset?: number;
    limit?: number;
  },
): Promise<{ items: ArtistListItem[]; next: number | null }> {
  const name = sql`translate(lower(${artist.name}), 'ё', 'е')`;
  // Names that start with neither letter («5'nizza») close the list.
  const alphabet = sql`case when ${name} ~ '^[а-я]' then ${sql.raw(locale === "ru" ? "0" : "1")} when ${name} ~ '^[a-z]' then ${sql.raw(locale === "ru" ? "1" : "0")} else 2 end`;
  const rows = await selectArtists(db, genre ? inCollection(genre) : undefined)
    .orderBy(
      ...(sort === "name"
        ? [alphabet, name]
        : [popularity, desc(songCount), name]),
      artist.id,
    )
    .limit(limit + 1)
    .offset(offset);
  return {
    items: rows.slice(0, limit),
    next: rows.length > limit ? offset + limit : null,
  };
}

/** Artists for search hits, in the order of the hits; those without published songs are skipped. */
export async function artistsById(
  db: Database,
  ids: string[],
  genre?: Genre,
): Promise<ArtistListItem[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await selectArtists(
    db,
    inArray(artist.id, ids),
    genre ? inCollection(genre) : undefined,
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Genres of the artists here, the ones with more artists first. */
export async function artistGenres(db: Database) {
  const rows = await db
    .select({ genres: artist.genres })
    .from(artist)
    .where(
      inArray(
        artist.id,
        db
          .select({ id: song.artistId })
          .from(song)
          .innerJoin(arrangement, eq(arrangement.songId, song.id))
          .where(eq(arrangement.status, "published")),
      ),
    );
  return GENRES.map((genre) => ({
    genre,
    count: rows.filter((row) => row.genres?.includes(genre)).length,
  }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
}

export type CollectionItem = {
  id: CollectionId;
  songCount: number;
  /** The most viewed artists of the collection, those with a picture first. */
  artists: Pick<ArtistListItem, "name" | "pictureSmallUrl">[];
};

/** A collection of a song or two looks like a mistake. */
const MIN_SONGS = 3;
const COVERS = 3;

/** Collections worth showing: ours first, then genres by the number of songs. */
export async function collectionList(db: Database): Promise<CollectionItem[]> {
  const counts = COLLECTIONS.map(
    (id) => sql<number>`count(*) filter (where ${inCollection(id)})`,
  );
  const rows = await db
    .select({
      name: artist.name,
      pictureSmallUrl: artist.pictureSmallUrl,
      counts: sql<number[]>`json_build_array(${sql.join(counts, sql`, `)})`,
    })
    .from(artist)
    .innerJoin(song, eq(song.artistId, artist.id))
    .innerJoin(arrangement, eq(arrangement.songId, song.id))
    .where(listed(db))
    .groupBy(artist.id)
    .orderBy(popularity, artist.name);

  const all = COLLECTIONS.map((id, index): CollectionItem => {
    const own = rows.filter((row) => (row.counts[index] ?? 0) > 0);
    return {
      id,
      songCount: own.reduce((sum, row) => sum + (row.counts[index] ?? 0), 0),
      artists: own
        // A picture says more than initials.
        .toSorted(
          (a, b) => Number(!a.pictureSmallUrl) - Number(!b.pictureSmallUrl),
        )
        .slice(0, COVERS)
        .map(({ name, pictureSmallUrl }) => ({ name, pictureSmallUrl })),
    };
  }).filter((item) => item.songCount >= MIN_SONGS);
  const editorial = all.slice(
    0,
    all.filter((item) => EDITORIAL.some((id) => id === item.id)).length,
  );
  return [
    ...editorial,
    ...all.slice(editorial.length).sort((a, b) => b.songCount - a.songCount),
  ];
}
