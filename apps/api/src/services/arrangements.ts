import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, ne, or } from "drizzle-orm";

import type { Database } from "../db";
import {
  arrangement,
  arrangementLike,
  arrangementSave,
  artist,
  song,
  user,
} from "../db/schema";
import { type ArrangementListItem, selectItems } from "./catalog";
import { viewerState } from "./social";

export const WITH_DETAILS = {
  song: {
    with: {
      artist: {
        columns: { id: true, name: true, slug: true, pictureSmallUrl: true },
      },
    },
  },
  author: { columns: { id: true, name: true, username: true } },
} as const;

async function findRows(db: Database, ids: string[]) {
  return db.query.arrangement.findMany({
    where: { id: { in: ids } },
    with: WITH_DETAILS,
  });
}

export type ArrangementRow = Awaited<ReturnType<typeof findRows>>[number];

/** `yours` is the viewer's own arrangement of the song, maybe this very one. */
type OtherVersions = { yours: string | null; others: number };

/** What the viewer may see of a song: what is published, and all of their own. */
const seenBy = (viewerId: string | undefined) =>
  viewerId ? visibleTo(viewerId) : eq(arrangement.status, "published");

/** The viewer's own arrangement of a song, the one they changed last. */
async function ownVersion(
  db: Database,
  songId: string,
  viewerId: string | undefined,
): Promise<string | null> {
  if (!viewerId) {
    return null;
  }
  const [own] = await db
    .select({ id: arrangement.id })
    .from(arrangement)
    .where(
      and(eq(arrangement.songId, songId), eq(arrangement.authorId, viewerId)),
    )
    .orderBy(desc(arrangement.updatedAt), desc(arrangement.id))
    .limit(1);
  return own?.id ?? null;
}

async function otherVersions(
  db: Database,
  { id, songId }: { id: string; songId: string },
  viewerId: string | undefined,
): Promise<OtherVersions> {
  const [yours, others] = await Promise.all([
    ownVersion(db, songId, viewerId),
    db.$count(
      arrangement,
      and(
        eq(arrangement.songId, songId),
        ne(arrangement.id, id),
        seenBy(viewerId),
      ),
    ),
  ]);
  return { yours, others };
}

type ViewSummary = Pick<ArrangementListItem, "level" | "tabs" | "instruments">;

/** The song page payload. Drafts are visible to their author only. */
export async function toView(
  db: Database,
  row: ArrangementRow | undefined,
  viewerId: string | undefined,
) {
  if (!row || (row.status === "draft" && row.authorId !== viewerId)) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
  const {
    song,
    author,
    songId,
    authorId: _authorId,
    viewCount,
    likeCount,
    saveCount,
    level,
    easy: _easy,
    barre: _barre,
    tabs,
    instruments,
    summaryVersion: _summaryVersion,
    ...rest
  } = row;
  // Optional: copies saved on devices before it existed and the editor's preview lack it.
  const summary: ViewSummary = { level, tabs, instruments };
  const { artist, artistId: _artistId, ...songFields } = song;
  const [versions, me]: [
    OtherVersions,
    Awaited<ReturnType<typeof viewerState>>,
  ] = await Promise.all([
    otherVersions(db, { id: row.id, songId }, viewerId),
    viewerState(db, viewerId ?? null, row.id),
  ]);
  return {
    ...rest,
    ...({ summary, versions } as {
      summary?: ViewSummary;
      versions?: OtherVersions;
    }),
    author,
    song: songFields,
    artist,
    stats: { views: viewCount, likes: likeCount, saves: saveCount },
    me,
  };
}

export type ArrangementView = Awaited<ReturnType<typeof toView>>;

export async function findView(
  db: Database,
  id: string,
  viewerId: string | undefined,
) {
  const [row] = await findRows(db, [id]);
  return toView(db, row, viewerId);
}

/** The song behind the id, as the viewer wants it: their own arrangement when they have one. */
export async function findPreferred(
  db: Database,
  id: string,
  viewerId: string | undefined,
) {
  const [row] = await db
    .select({ songId: arrangement.songId })
    .from(arrangement)
    .where(eq(arrangement.id, id));
  const own = row && (await ownVersion(db, row.songId, viewerId));
  return findView(db, own ?? id, viewerId);
}

/**
 * The song at `/songs/[artist]/[song]`: the asked `version`, else the viewer's own arrangement,
 * else the best liked published one and the latest of them. Lists show that last one, see `listed`.
 */
export async function findBySlug(
  db: Database,
  {
    artistSlug,
    songSlug,
    version,
  }: { artistSlug: string; songSlug: string; version?: string },
  viewerId: string | undefined,
) {
  const [found] = await db
    .select({ id: song.id })
    .from(song)
    .innerJoin(artist, eq(artist.id, song.artistId))
    .where(and(eq(artist.slug, artistSlug), eq(song.slug, songSlug)));
  if (!found) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
  const own = version ?? (await ownVersion(db, found.id, viewerId));
  const row = await db.query.arrangement.findFirst({
    where: own
      ? { id: own, songId: found.id }
      : { songId: found.id, status: "published" },
    orderBy: {
      likeCount: "desc",
      saveCount: "desc",
      createdAt: "desc",
      id: "desc",
    },
    with: WITH_DETAILS,
  });
  return toView(db, row, viewerId);
}

const MAX_VERSIONS = 50;

/** The other arrangements of the same song the viewer may see, the best liked first. */
export async function versionsOf(
  db: Database,
  id: string,
  viewerId: string | undefined,
) {
  const rows = await db
    .select({
      id: arrangement.id,
      authorId: arrangement.authorId,
      author: user.name,
      username: user.username,
      likes: arrangement.likeCount,
      status: arrangement.status,
    })
    .from(arrangement)
    .leftJoin(user, eq(user.id, arrangement.authorId))
    .where(
      and(
        inArray(
          arrangement.songId,
          db
            .select({ songId: arrangement.songId })
            .from(arrangement)
            .where(and(eq(arrangement.id, id), seenBy(viewerId))),
        ),
        ne(arrangement.id, id),
        seenBy(viewerId),
      ),
    )
    .orderBy(
      desc(arrangement.likeCount),
      desc(arrangement.saveCount),
      desc(arrangement.createdAt),
      desc(arrangement.id),
    )
    .limit(MAX_VERSIONS);
  return rows.map(({ authorId, author, username, ...row }) => ({
    ...row,
    author: author || username,
    yours: viewerId !== undefined && authorId === viewerId,
  }));
}

/** Rows for ids in the given order, skipping ids that no longer exist. */
async function inOrder(db: Database, ids: string[]) {
  if (ids.length === 0) {
    return [];
  }
  const rows = new Map((await findRows(db, ids)).map((row) => [row.id, row]));
  return ids.flatMap((id) => rows.get(id) ?? []);
}

/** Drafts are for their authors only, even when someone liked or saved them before. */
const visibleTo = (userId: string) =>
  or(eq(arrangement.status, "published"), eq(arrangement.authorId, userId));

/** Full song pages of the user's saved arrangements, newest first, for offline storage. */
export async function savedArrangements(db: Database, userId: string) {
  const saves = await db
    .select({ id: arrangementSave.arrangementId })
    .from(arrangementSave)
    .innerJoin(arrangement, eq(arrangement.id, arrangementSave.arrangementId))
    .where(and(eq(arrangementSave.userId, userId), visibleTo(userId)))
    .orderBy(desc(arrangementSave.createdAt));
  const rows = await inOrder(
    db,
    saves.map((save) => save.id),
  );
  return Promise.all(rows.map((row) => toView(db, row, userId)));
}

/**
 * What the device compares its copies with: a song that is missing or older there is downloaded
 * with `arrangements.byId`, one that is not in the list is dropped.
 */
export function savedIndex(db: Database, userId: string) {
  return db
    .select({ id: arrangement.id, updatedAt: arrangement.updatedAt })
    .from(arrangementSave)
    .innerJoin(arrangement, eq(arrangement.id, arrangementSave.arrangementId))
    .where(and(eq(arrangementSave.userId, userId), visibleTo(userId)))
    .orderBy(desc(arrangementSave.createdAt));
}

export function likedArrangements(db: Database, userId: string) {
  return selectItems(db)
    .innerJoin(
      arrangementLike,
      eq(arrangementLike.arrangementId, arrangement.id),
    )
    .where(and(eq(arrangementLike.userId, userId), visibleTo(userId)))
    .orderBy(desc(arrangementLike.createdAt));
}

export function myArrangements(db: Database, userId: string) {
  return selectItems(db, { status: arrangement.status })
    .where(eq(arrangement.authorId, userId))
    .orderBy(desc(arrangement.createdAt));
}
