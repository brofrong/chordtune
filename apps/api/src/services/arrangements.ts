import { TRPCError } from "@trpc/server";
import { and, desc, eq, or } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, arrangementLike, arrangementSave } from "../db/schema";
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
    songId: _songId,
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
  return {
    ...rest,
    ...({ summary } as { summary?: ViewSummary }),
    author,
    song: songFields,
    artist,
    stats: { views: viewCount, likes: likeCount, saves: saveCount },
    me: await viewerState(db, viewerId ?? null, row.id),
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
  return selectItems(db)
    .where(eq(arrangement.authorId, userId))
    .orderBy(desc(arrangement.createdAt));
}
