import { lyrics, parse } from "@chordtune/chord-sheet";
import { eq } from "drizzle-orm";

import {
  type ArrangementDoc,
  type ArtistDoc,
  SEARCH_VERSION,
  type SearchIndex,
} from ".";
import { getConfig, setConfig } from "../config-store";
import type { Database } from "../db";
import { type arrangement, type artist, song } from "../db/schema";
import { otherScript, soundKey } from "../lib/translit";

type ArtistRow = typeof artist.$inferSelect;
/** Parts and recordings are not searched, and all of them at once may not fit in memory. */
const COLUMNS = { parts: false, recording: false } as const;
type ArrangementRow = Omit<
  typeof arrangement.$inferSelect,
  keyof typeof COLUMNS
> & {
  song: typeof song.$inferSelect & { artist: ArtistRow };
};

const WITH_SONG_AND_ARTIST = { song: { with: { artist: true } } } as const;

export function toArtistDoc(row: ArtistRow, songCount: number): ArtistDoc {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    nameTranslit: otherScript(row.name),
    sound: soundKey(row.name),
    songCount,
    pictureSmallUrl: row.pictureSmallUrl,
  };
}

export function toArrangementDoc(row: ArrangementRow): ArrangementDoc {
  const { song: songRow } = row;
  return {
    id: row.id,
    songId: songRow.id,
    songSlug: songRow.slug,
    artistId: songRow.artist.id,
    artistSlug: songRow.artist.slug,
    artist: songRow.artist.name,
    artistTranslit: otherScript(songRow.artist.name),
    artistPictureSmallUrl: songRow.artist.pictureSmallUrl,
    title: songRow.title,
    titleTranslit: otherScript(songRow.title),
    sound: soundKey(`${songRow.artist.name} ${songRow.title}`),
    lyrics: lyrics(parse(row.content).doc),
    chords: row.chords,
    views: row.viewCount,
    likes: row.likeCount,
    createdAt: row.createdAt.getTime(),
  };
}

/**
 * Pushes one arrangement and its artist to the search index after the transaction commits.
 * Search is secondary, so a failure is logged and never fails the save.
 */
export async function syncArrangement(
  db: Database,
  search: SearchIndex,
  arrangementId: string,
) {
  try {
    const row = await db.query.arrangement.findFirst({
      where: { id: arrangementId },
      columns: COLUMNS,
      with: WITH_SONG_AND_ARTIST,
    });
    if (!row) {
      return;
    }
    if (row.status === "published") {
      await search.upsertArrangement(toArrangementDoc(row));
    } else {
      await search.deleteArrangement(row.id);
    }
    const songCount = await db.$count(
      song,
      eq(song.artistId, row.song.artistId),
    );
    await search.upsertArtist(toArtistDoc(row.song.artist, songCount));
  } catch (error) {
    console.error(`Search sync failed for arrangement ${arrangementId}`, error);
  }
}

/** Rebuilds both indexes from Postgres. */
export async function reindexAll(db: Database, search: SearchIndex) {
  const artists = await db.query.artist.findMany({
    with: { songs: { columns: { id: true } } },
  });
  const arrangements = await db.query.arrangement.findMany({
    where: { status: "published" },
    columns: COLUMNS,
    with: WITH_SONG_AND_ARTIST,
  });
  await search.replaceAll(
    artists.map((row) => toArtistDoc(row, row.songs.length)),
    arrangements.map(toArrangementDoc),
  );
  return { artists: artists.length, arrangements: arrangements.length };
}

/**
 * Pushes an artist and all its published arrangements, after its name or pictures changed.
 * Search is secondary, so a failure is logged and never fails the change.
 */
export async function syncArtist(
  db: Database,
  search: SearchIndex,
  artistId: string,
) {
  try {
    const row = await db.query.artist.findFirst({
      where: { id: artistId },
      with: { songs: { columns: { id: true } } },
    });
    if (!row) {
      return;
    }
    await search.upsertArtist(toArtistDoc(row, row.songs.length));
    const songIds = row.songs.map((songRow) => songRow.id);
    if (songIds.length === 0) {
      return;
    }
    const rows = await db.query.arrangement.findMany({
      where: { status: "published", songId: { in: songIds } },
      columns: COLUMNS,
      with: WITH_SONG_AND_ARTIST,
    });
    for (const arrangementRow of rows) {
      await search.upsertArrangement(toArrangementDoc(arrangementRow));
    }
  } catch (error) {
    console.error(`Search sync failed for artist ${artistId}`, error);
  }
}

const VERSION_KEY = "SEARCH_VERSION";

/**
 * Rebuilds the index after an update that changed its documents. Runs beside the server, not
 * before it: until it is done the search works as it did, and a failure is retried on the next
 * start.
 */
export async function upgradeSearch(db: Database, search: SearchIndex) {
  try {
    if ((await getConfig<number>(db, VERSION_KEY)) === SEARCH_VERSION) {
      return false;
    }
    await reindexAll(db, search);
    await setConfig(db, VERSION_KEY, SEARCH_VERSION);
    return true;
  } catch (error) {
    console.error("Search index upgrade failed", error);
    return false;
  }
}
