import { lyrics, parse } from "@chordtune/chord-sheet";
import { and, countDistinct, eq } from "drizzle-orm";

import {
  type ArrangementDoc,
  type ArtistDoc,
  SEARCH_VERSION,
  type SearchIndex,
} from ".";
import { getConfig, setConfig } from "../config-store";
import type { Database } from "../db";
import { arrangement, artist, song } from "../db/schema";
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

/** Songs everyone can see: a private one must not show even as a number. */
async function publicSongCount(db: Database, artistId: string) {
  const [row] = await db
    .select({ count: countDistinct(song.id) })
    .from(song)
    .innerJoin(arrangement, eq(arrangement.songId, song.id))
    .where(
      and(eq(song.artistId, artistId), eq(arrangement.status, "published")),
    );
  return row?.count ?? 0;
}

/** Pushes the artist, or takes out one who is gone or has nothing for everyone to see. */
async function pushArtist(db: Database, search: SearchIndex, artistId: string) {
  const [row] = await db.select().from(artist).where(eq(artist.id, artistId));
  const songCount = row ? await publicSongCount(db, artistId) : 0;
  await (row && songCount > 0
    ? search.upsertArtist(toArtistDoc(row, songCount))
    : search.deleteArtist(artistId));
}

/** Like `syncArrangement`, when only the artist's songs changed. */
export async function syncArtistDoc(
  db: Database,
  search: SearchIndex,
  artistId: string,
) {
  try {
    await pushArtist(db, search, artistId);
  } catch (error) {
    console.error(`Search sync failed for artist ${artistId}`, error);
  }
}

/** Takes a deleted arrangement out of the index. */
export async function dropArrangement(search: SearchIndex, id: string) {
  try {
    await search.deleteArrangement(id);
  } catch (error) {
    console.error(`Search kept the deleted arrangement ${id}`, error);
  }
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
      // Deleted while its update was waiting.
      await search.deleteArrangement(arrangementId);
      return;
    }
    if (row.status === "published") {
      await search.upsertArrangement(toArrangementDoc(row));
    } else {
      await search.deleteArrangement(row.id);
    }
    await pushArtist(db, search, row.song.artistId);
  } catch (error) {
    console.error(`Search sync failed for arrangement ${arrangementId}`, error);
  }
}

/** Rebuilds both indexes from Postgres. */
export async function reindexAll(db: Database, search: SearchIndex) {
  const artists = await db
    .select({ row: artist, songCount: countDistinct(song.id) })
    .from(artist)
    .innerJoin(song, eq(song.artistId, artist.id))
    .innerJoin(
      arrangement,
      and(eq(arrangement.songId, song.id), eq(arrangement.status, "published")),
    )
    .groupBy(artist.id);
  const arrangements = await db.query.arrangement.findMany({
    where: { status: "published" },
    columns: COLUMNS,
    with: WITH_SONG_AND_ARTIST,
  });
  await search.replaceAll(
    artists.map(({ row, songCount }) => toArtistDoc(row, songCount)),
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
    await pushArtist(db, search, artistId);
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
