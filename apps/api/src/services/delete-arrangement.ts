import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, artist, song } from "../db/schema";
import type { SearchIndex } from "../search";
import { dropArrangement, syncArtistDoc } from "../search/documents";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Deletes the song when nobody has an arrangement of it any more, and then its artist when no
 * songs are left. The rows are locked first: deleting them would take along an arrangement
 * somebody adds at the same moment.
 */
export async function dropEmptySong(tx: Transaction, songId: string) {
  const [row] = await tx
    .select({ artistId: song.artistId })
    .from(song)
    .where(eq(song.id, songId))
    .for("update");
  if (!row || (await tx.$count(arrangement, eq(arrangement.songId, songId)))) {
    return;
  }
  await tx.delete(song).where(eq(song.id, songId));
  await tx
    .select({ id: artist.id })
    .from(artist)
    .where(eq(artist.id, row.artistId))
    .for("update");
  if (!(await tx.$count(song, eq(song.artistId, row.artistId)))) {
    await tx.delete(artist).where(eq(artist.id, row.artistId));
  }
}

/**
 * Deletes the author's own arrangement with its likes, saves and plays. A transcription it was
 * made from stays and can become a song again.
 */
export async function deleteArrangement(
  db: Database,
  search: SearchIndex,
  { id, authorId }: { id: string; authorId: string },
) {
  const artistId = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        authorId: arrangement.authorId,
        songId: arrangement.songId,
        artistId: song.artistId,
      })
      .from(arrangement)
      .innerJoin(song, eq(song.id, arrangement.songId))
      .where(eq(arrangement.id, id));
    if (!row) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Arrangement not found",
      });
    }
    if (row.authorId !== authorId) {
      throw new TRPCError({ code: "FORBIDDEN" });
    }
    await tx.delete(arrangement).where(eq(arrangement.id, id));
    await dropEmptySong(tx, row.songId);
    return row.artistId;
  });
  await dropArrangement(search, id);
  await syncArtistDoc(db, search, artistId);
}

/** An account goes with what only it could see; published arrangements stay without an author. */
export async function deletePrivateArrangements(
  db: Database,
  search: SearchIndex,
  authorId: string,
) {
  const rows = await db
    .select({ id: arrangement.id })
    .from(arrangement)
    .where(
      and(eq(arrangement.authorId, authorId), eq(arrangement.status, "draft")),
    );
  for (const { id } of rows) {
    await deleteArrangement(db, search, { id, authorId });
  }
}
