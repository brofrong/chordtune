import type {
  Rhythm,
  SongPart,
  SongRecording,
  SongTuningId,
  Voicings,
  ZenModeId,
} from "@chordtune/chord-sheet";
import { defineRelations, sql } from "drizzle-orm";
import {
  bigint,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import type { Wiki } from "../services/artist-sources";
import {
  account,
  authRelations,
  passkey,
  session,
  user,
  verification,
} from "./auth-schema";

export * from "./auth-schema";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

export const artist = pgTable(
  "artist",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    /** The Deezer artist the pictures come from; picking it again finds this artist. */
    deezerId: bigint("deezer_id", { mode: "number" }).unique(),
    /** Deezer's 1000×1000 picture, for the artist page. */
    pictureUrl: text("picture_url"),
    /** Deezer's 250×250 picture, for lists. */
    pictureSmallUrl: text("picture_small_url"),
    wikidataId: text("wikidata_id"),
    /** Wikipedia summaries by language, fetched when the artist is created or relinked. */
    wiki: jsonb("wiki").$type<Wiki>(),
    /** When Wikipedia was last asked; `null` if never. */
    enrichedAt: timestamp("enriched_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("artist_name_lower_idx").on(sql`lower(${table.name})`),
  ],
);

export const song = pgTable(
  "song",
  {
    id: id(),
    artistId: text("artist_id")
      .notNull()
      .references(() => artist.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [unique("song_artist_slug_unique").on(table.artistId, table.slug)],
);

export const ARRANGEMENT_STATUSES = ["draft", "published"] as const;

/** One user's chords for a song; a song can have several. */
export const arrangement = pgTable(
  "arrangement",
  {
    id: id(),
    songId: text("song_id")
      .notNull()
      .references(() => song.id, { onDelete: "cascade" }),
    // Null once the author deletes their account: the arrangement stays, credited to «Anonymous».
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Song source in the `${Chord}` format of `@chordtune/chord-sheet`. */
    content: text("content").notNull(),
    rhythms: jsonb("rhythms").$type<Rhythm[]>().notNull().default([]),
    /** Unique chords from `chordList`, for «songs with only these chords» filters. */
    chords: text("chords").array().notNull().default([]),
    key: text("key"),
    capo: integer("capo"),
    tempo: integer("tempo"),
    notes: text("notes").notNull().default(""),
    tuning: text("tuning").$type<SongTuningId>().notNull().default("standard"),
    /** The author's shape per chord (keyed like `chordList`), thickest string first. */
    voicings: jsonb("voicings").$type<Voicings>().notNull().default({}),
    /** Zen view the author suggests; `null` lets the app pick. */
    zenMode: text("zen_mode").$type<ZenModeId>(),
    /** The other instruments of the band, bar for bar with the song. */
    parts: jsonb("parts").$type<SongPart[]>().notNull().default([]),
    /** Bars of the song in its original recording; `null` when there is none. */
    recording: jsonb("recording").$type<SongRecording>(),
    status: text("status", { enum: ARRANGEMENT_STATUSES })
      .notNull()
      .default("published"),
    // Denormalised counters, changed in the same transaction as the action rows below.
    viewCount: integer("view_count").notNull().default(0),
    likeCount: integer("like_count").notNull().default(0),
    saveCount: integer("save_count").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("arrangement_song_idx").on(table.songId),
    index("arrangement_author_idx").on(table.authorId),
    index("arrangement_chords_idx").using("gin", table.chords),
  ],
);

/** Auth tables for the Better Auth adapter. */
const arrangementRef = () =>
  text("arrangement_id")
    .notNull()
    .references(() => arrangement.id, { onDelete: "cascade" });
const userRef = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

/** At most one view per viewer (user id or anonymous device key) per day. */
export const arrangementView = pgTable(
  "arrangement_view",
  {
    arrangementId: arrangementRef(),
    viewerKey: text("viewer_key").notNull(),
    day: date("day").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.arrangementId, table.viewerKey, table.day] }),
  ],
);

const userAction = (name: string) =>
  pgTable(
    name,
    {
      userId: userRef(),
      arrangementId: arrangementRef(),
      createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (table) => [primaryKey({ columns: [table.userId, table.arrangementId] })],
  );

export const arrangementLike = userAction("arrangement_like");
export const arrangementSave = userAction("arrangement_save");

/** How many times a user played an arrangement. */
export const arrangementPlay = pgTable(
  "arrangement_play",
  {
    userId: userRef(),
    arrangementId: arrangementRef(),
    count: integer("count").notNull().default(0),
    lastPlayedAt: timestamp("last_played_at").defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.arrangementId] })],
);

export const TRANSCRIPTION_STATUSES = [
  "queued",
  "running",
  "done",
  "failed",
] as const;

/** A recording a user gave to be turned into a song. The audio stays with the transcriber. */
export const transcription = pgTable(
  "transcription",
  {
    id: id(),
    userId: userRef(),
    /** Job of the transcriber service. */
    jobId: text("job_id"),
    /** File name or the title behind the link. */
    title: text("title").notNull(),
    youtubeId: text("youtube_id"),
    status: text("status", { enum: TRANSCRIPTION_STATUSES })
      .notNull()
      .default("queued"),
    stage: text("stage"),
    progress: real("progress").notNull().default(0),
    error: text("error"),
    /** What the transcriber heard, as `ScoreDraft`. */
    draft: jsonb("draft"),
    /** The song made from the draft. */
    arrangementId: text("arrangement_id").references(() => arrangement.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    /** The last sign of life from the transcriber; a job without one for long has failed. */
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    /** Removed by the user: hidden, but still counted in the daily limit. */
    removedAt: timestamp("removed_at"),
  },
  (table) => [index("transcription_user_idx").on(table.userId)],
);

/** Server settings kept in the database rather than the environment, e.g. the auth secret. */
export const appConfig = pgTable("app_config", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const tables = { user, session, account, verification, passkey };

const appRelations = defineRelations(
  {
    user,
    artist,
    song,
    arrangement,
    arrangementView,
    arrangementLike,
    arrangementSave,
    arrangementPlay,
    transcription,
  },
  (r) => ({
    artist: {
      songs: r.many.song({ from: r.artist.id, to: r.song.artistId }),
    },
    song: {
      artist: r.one.artist({
        from: r.song.artistId,
        to: r.artist.id,
        optional: false,
      }),
      arrangements: r.many.arrangement({
        from: r.song.id,
        to: r.arrangement.songId,
      }),
    },
    arrangement: {
      song: r.one.song({
        from: r.arrangement.songId,
        to: r.song.id,
        optional: false,
      }),
      author: r.one.user({
        from: r.arrangement.authorId,
        to: r.user.id,
        optional: true,
      }),
    },
  }),
);

// `defineRelationsPart` entries must come last.
export const relations = { ...appRelations, ...authRelations };
