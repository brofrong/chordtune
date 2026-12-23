import { chordKey, isChord, type PartInstrument } from "@chordtune/chord-sheet";
import {
  and,
  arrayContained,
  count,
  desc,
  eq,
  gte,
  inArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias, type SelectedFields } from "drizzle-orm/pg-core";

import type { Database } from "../db";
import {
  arrangement,
  arrangementPlay,
  arrangementView,
  artist,
  song,
} from "../db/schema";
import { type CollectionId, inCollection } from "./collections";
import type { SongLevel } from "./song-summary";

/** A song in a list. Never carries `content` or `parts`. */
export type ArrangementListItem = {
  id: string;
  artist: string;
  artistSlug: string;
  artistPictureSmallUrl: string | null;
  title: string;
  songSlug: string;
  views: number;
  likes: number;
  chords: string[];
  /** 1 easy, 2 medium, 3 hard; `null` when unknown. */
  level: SongLevel | null;
  tabs: boolean;
  instruments: PartInstrument[];
  /** The line of the lyrics the search found, when it found it only there. */
  line?: string;
};

const itemColumns = {
  id: arrangement.id,
  artist: artist.name,
  artistSlug: artist.slug,
  artistPictureSmallUrl: artist.pictureSmallUrl,
  title: song.title,
  songSlug: song.slug,
  views: arrangement.viewCount,
  likes: arrangement.likeCount,
  chords: arrangement.chords,
  level: arrangement.level,
  tabs: arrangement.tabs,
  instruments: arrangement.instruments,
};

export function selectItems<T extends SelectedFields = Record<never, never>>(
  db: Database,
  extra?: T,
) {
  return db
    .select({ ...itemColumns, ...(extra as T) })
    .from(arrangement)
    .innerJoin(song, eq(song.id, arrangement.songId))
    .innerJoin(artist, eq(artist.id, song.artistId))
    .$dynamic();
}

export const CHARTS = ["week", "all", "new", "title"] as const;
export type Chart = (typeof CHARTS)[number];

export type CatalogFilters = {
  artistId?: string;
  collection?: CollectionId;
  /** Open chords only. */
  easy?: boolean;
  noBarre?: boolean;
  /** Tabs in the text or parts of a band. */
  tabs?: boolean;
  /** Playable with these chords and no others. */
  chords?: string[];
};

export type Page = { items: ArrangementListItem[]; next: number | null };

export const PAGE_SIZE = 20;
const WEEK_DAYS = 7;
/** A play says more about a song than a glance at its page. */
const PLAY_WEIGHT = 3;

const ENHARMONIC: Record<string, string> = {
  "A#": "Bb",
  "C#": "Db",
  "D#": "Eb",
  "F#": "Gb",
  "G#": "Ab",
};
const RESPELLED: Record<string, string> = {
  ...ENHARMONIC,
  ...Object.fromEntries(
    Object.entries(ENHARMONIC).map(([sharp, flat]) => [flat, sharp]),
  ),
};

/** Every way a song may spell these chords: `Bb` also finds songs written with `A#`. */
export function chordSpellingsOf(chords: readonly string[]): string[] {
  const all = new Set<string>();
  for (const raw of chords) {
    const key = chordKey(raw);
    if (!key) {
      continue;
    }
    all.add(key);
    const [body = "", bass] = key.split("/");
    const respell = (name: string) =>
      name.replace(/^[A-G][#b]/, (root) => RESPELLED[root] ?? root);
    for (const top of [body, respell(body)]) {
      for (const low of bass ? [bass, respell(bass)] : [null]) {
        all.add(low ? `${top}/${low}` : top);
      }
    }
  }
  return [...all];
}

/** Cyrillic letters that look like the chord ones: a Russian keyboard is often still on. */
const LOOKALIKES: Record<string, string> = {
  а: "a",
  в: "b",
  с: "c",
  е: "e",
  н: "h",
  м: "m",
};

/**
 * The chords of a query made of nothing else: `Am F C G`, `am, f, c`, `Ам-С`. One word is not
 * enough, it may as well be a title. Null when the query is a usual one.
 */
export function chordQuery(q: string): string[] | null {
  const words = q
    .trim()
    .split(/[\s,;|–—-]+/)
    .filter(Boolean);
  if (words.length < 2) {
    return null;
  }
  const chords: string[] = [];
  for (const word of words) {
    const latin = word.replace(/[а-я]/gi, (letter) => {
      const twin = LOOKALIKES[letter.toLowerCase()];
      return !twin
        ? letter
        : letter === letter.toLowerCase()
          ? twin
          : twin.toUpperCase();
    });
    const chord = latin.charAt(0).toUpperCase() + latin.slice(1);
    if (!isChord(chord)) {
      return null;
    }
    chords.push(chordKey(chord) ?? chord);
  }
  return [...new Set(chords)];
}

function playableWith(chords: string[] | undefined): SQL | undefined {
  if (!chords) {
    return undefined;
  }
  const known = chordSpellingsOf(chords);
  return known.length === 0
    ? sql`false`
    : and(
        arrayContained(arrangement.chords, known),
        // A song without chords is contained in any set of them.
        sql`cardinality(${arrangement.chords}) > 0`,
      );
}

function filterConditions(filters: CatalogFilters): (SQL | undefined)[] {
  return [
    filters.artistId ? eq(song.artistId, filters.artistId) : undefined,
    filters.collection ? inCollection(filters.collection) : undefined,
    filters.easy ? eq(arrangement.easy, true) : undefined,
    filters.noBarre ? eq(arrangement.barre, false) : undefined,
    filters.tabs
      ? or(
          eq(arrangement.tabs, true),
          sql`cardinality(${arrangement.instruments}) > 0`,
        )
      : undefined,
    playableWith(filters.chords),
  ];
}

const better = alias(arrangement, "better");

/**
 * Published, and the one the song's page opens (`arrangements.bySlug` has the same order): a song
 * with several arrangements is listed once.
 */
export function listed(db: Database) {
  return and(
    eq(arrangement.status, "published"),
    sql`not exists ${db
      .select({ one: sql`1` })
      .from(better)
      .where(
        and(
          eq(better.songId, arrangement.songId),
          eq(better.status, "published"),
          sql`(${better.likeCount}, ${better.saveCount}, ${better.createdAt}, ${better.id}) > (${arrangement.likeCount}, ${arrangement.saveCount}, ${arrangement.createdAt}, ${arrangement.id})`,
        ),
      )}`,
  );
}

function paged(
  rows: ArrangementListItem[],
  offset: number,
  limit: number,
): Page {
  return {
    items: rows.slice(0, limit),
    next: rows.length > limit ? offset + limit : null,
  };
}

const dayAgo = (days: number, now: Date) =>
  new Date(now.getTime() - days * 86_400_000);

/**
 * One page of a chart. The week counts one view per viewer a day and everyone who played; songs
 * nobody touched this week follow in the all-time order, so a quiet week still has a full chart.
 */
export async function chartPage(
  db: Database,
  {
    chart,
    filters = {},
    offset = 0,
    limit = PAGE_SIZE,
    now = new Date(),
  }: {
    chart: Chart;
    filters?: CatalogFilters;
    offset?: number;
    limit?: number;
    now?: Date;
  },
): Promise<Page> {
  const where = and(listed(db), ...filterConditions(filters));
  const byNew = [desc(arrangement.createdAt), arrangement.id];
  const byAll = [desc(arrangement.viewCount), ...byNew];

  if (chart !== "week") {
    const order = {
      new: byNew,
      all: byAll,
      title: [sql`translate(lower(${song.title}), 'ё', 'е')`, arrangement.id],
    }[chart];
    const rows = await selectItems(db)
      .where(where)
      .orderBy(...order)
      .limit(limit + 1)
      .offset(offset);
    return paged(rows, offset, limit);
  }

  const since = dayAgo(WEEK_DAYS, now);
  const views = db
    .select({ id: arrangementView.arrangementId, n: count().as("n") })
    .from(arrangementView)
    .where(gte(arrangementView.day, since.toISOString().slice(0, 10)))
    .groupBy(arrangementView.arrangementId)
    .as("week_views");
  const plays = db
    .select({ id: arrangementPlay.arrangementId, n: count().as("n") })
    .from(arrangementPlay)
    .where(gte(arrangementPlay.lastPlayedAt, since))
    .groupBy(arrangementPlay.arrangementId)
    .as("week_plays");
  const rows = await selectItems(db)
    .leftJoin(views, eq(views.id, arrangement.id))
    .leftJoin(plays, eq(plays.id, arrangement.id))
    .where(where)
    .orderBy(
      sql`coalesce(${views.n}, 0) + ${PLAY_WEIGHT} * coalesce(${plays.n}, 0) desc`,
      ...byAll,
    )
    .limit(limit + 1)
    .offset(offset);
  return paged(rows, offset, limit);
}

/** Songs playable with these chords; those that use more of them first. */
export async function songsWithChords(
  db: Database,
  {
    chords,
    filters = {},
    offset = 0,
    limit = PAGE_SIZE,
  }: {
    chords: string[];
    filters?: CatalogFilters;
    offset?: number;
    limit?: number;
  },
): Promise<Page> {
  const rows = await selectItems(db)
    .where(
      and(
        listed(db),
        ...filterConditions({ chords }),
        ...filterConditions(filters),
      ),
    )
    .orderBy(
      desc(sql`cardinality(${arrangement.chords})`),
      desc(arrangement.viewCount),
      desc(arrangement.createdAt),
      arrangement.id,
    )
    .limit(limit + 1)
    .offset(offset);
  return paged(rows, offset, limit);
}

/** Fresh list items for search hits, in the order of the hits; filtered-out ones are skipped. */
export async function itemsById(
  db: Database,
  ids: string[],
  filters: CatalogFilters = {},
): Promise<ArrangementListItem[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await selectItems(db).where(
    and(
      inArray(arrangement.id, ids),
      eq(arrangement.status, "published"),
      ...filterConditions(filters),
    ),
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** What the user played last, for a device that has not seen it yet. */
export function recentlyPlayed(db: Database, userId: string, limit = 12) {
  return selectItems(db)
    .innerJoin(
      arrangementPlay,
      eq(arrangementPlay.arrangementId, arrangement.id),
    )
    .where(
      and(
        eq(arrangementPlay.userId, userId),
        or(
          eq(arrangement.status, "published"),
          eq(arrangement.authorId, userId),
        ),
      ),
    )
    .orderBy(desc(arrangementPlay.lastPlayedAt))
    .limit(limit);
}
