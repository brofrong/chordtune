import {
  chordKey,
  chordList,
  isChord,
  isRhythm,
  isShape,
  isSongPart,
  isSongRecording,
  MAX_PARTS,
  parse,
  type Rhythm,
  SONG_TUNING_IDS,
  type SongPart,
  type SongRecording,
  validate,
  ZEN_MODES,
} from "@chordtune/chord-sheet";
import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../db";
import {
  arrangement,
  ARRANGEMENT_STATUSES,
  artist,
  song,
  transcription,
} from "../db/schema";
import { slugify } from "../lib/translit";
import type { SearchIndex } from "../search";
import {
  syncArrangement,
  syncArtist,
  syncArtistDoc,
} from "../search/documents";
import {
  type ArtistSources,
  type DeezerArtist,
  noArtistSources,
} from "./artist-sources";
import { dropEmptySong } from "./delete-arrangement";
import { summarizeSong, SUMMARY_VERSION } from "./song-summary";

export const MAX_CONTENT_LENGTH = 50_000;
export const MAX_RHYTHMS = 16;
export const MAX_VOICINGS = 64;
const SONG_STRINGS = 6;

export const arrangementInput = z.object({
  artist: z.union([
    z.object({ id: z.string() }),
    z.object({
      deezerId: z.number().int().positive(),
      name: z.string().trim().min(1).max(120),
    }),
    z.object({ name: z.string().trim().min(1).max(120) }),
  ]),
  song: z.union([
    z.object({ id: z.string() }),
    z.object({ title: z.string().trim().min(1).max(200) }),
  ]),
  content: z.string().max(MAX_CONTENT_LENGTH),
  rhythms: z
    .array(z.custom<Rhythm>(isRhythm, "Invalid rhythm"))
    .max(MAX_RHYTHMS)
    .refine(
      (rhythms) => new Set(rhythms.map((r) => r.key)).size === rhythms.length,
      {
        message: "Rhythm keys must be unique",
      },
    ),
  capo: z.number().int().min(0).max(12).nullable(),
  tempo: z.number().int().min(30).max(300).nullable(),
  key: z.string().trim().max(8).nullable(),
  notes: z.string().max(5_000),
  tuning: z.enum(SONG_TUNING_IDS),
  voicings: z
    .record(
      z.string(),
      z.custom<(number | null)[]>(
        (value) => isShape(value, SONG_STRINGS),
        "Invalid shape",
      ),
    )
    .refine((voicings) => Object.keys(voicings).every(isChord), {
      message: "Invalid chord",
    })
    .refine((voicings) => Object.keys(voicings).length <= MAX_VOICINGS, {
      message: `At most ${MAX_VOICINGS} voicings`,
    }),
  zenMode: z.enum(ZEN_MODES).nullable(),
  /** Left out by app versions without parts: the stored ones stay. */
  parts: z
    .array(z.custom<SongPart>(isSongPart, "Invalid part"))
    .max(MAX_PARTS)
    .refine(
      (parts) => new Set(parts.map((part) => part.id)).size === parts.length,
      { message: "Part ids must be unique" },
    )
    .optional(),
  recording: z
    .custom<SongRecording>(isSongRecording, "Invalid recording")
    .nullable()
    .optional(),
  /**
   * `draft` is seen by its author only. Left out by app versions without the choice: a new song is
   * for everyone, a saved one stays as it was.
   */
  status: z.enum(ARRANGEMENT_STATUSES).optional(),
});

export type ArrangementInput = z.infer<typeof arrangementInput>;

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** `base`, `base-2`, `base-3`… — the first one `taken` says is free. */
async function freeSlug(
  name: string,
  taken: (slug: string) => Promise<boolean>,
) {
  const base = slugify(name) || "untitled";
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await taken(slug))) {
      return slug;
    }
  }
}

type ArtistRow = typeof artist.$inferSelect;

/**
 * Resolves the artist row for the save. `linked` is true only when an existing artist (matched by
 * name) just got its first Deezer link: its other search documents need a re-sync, since they keep
 * the old (missing) picture otherwise.
 */
async function resolveArtist(
  tx: Transaction,
  input: ArrangementInput["artist"],
  deezer: DeezerArtist | null,
): Promise<{ row: ArtistRow; linked: boolean }> {
  if ("id" in input) {
    const found = await tx.query.artist.findFirst({ where: { id: input.id } });
    if (!found) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Artist not found" });
    }
    return { row: found, linked: false };
  }
  if (deezer) {
    const [linked] = await tx
      .select()
      .from(artist)
      .where(eq(artist.deezerId, deezer.deezerId));
    if (linked) {
      return { row: linked, linked: false };
    }
  }
  const name = deezer?.name ?? input.name;
  const pictures = deezer && {
    deezerId: deezer.deezerId,
    pictureUrl: deezer.pictureUrl,
    pictureSmallUrl: deezer.pictureSmallUrl,
  };
  const [existing] = await tx
    .select()
    .from(artist)
    .where(eq(sql`lower(${artist.name})`, name.toLowerCase()));
  if (existing) {
    // Names are unique, so a namesake linked to another Deezer artist stays as it is.
    if (!pictures || existing.deezerId !== null) {
      return { row: existing, linked: false };
    }
    // Reset enrichedAt: the background enrichment runs again, now able to look the artist up by
    // its reliable Deezer id instead of by name.
    const [linked] = await tx
      .update(artist)
      .set({ ...pictures, enrichedAt: null })
      .where(eq(artist.id, existing.id))
      .returning();
    return { row: linked ?? existing, linked: true };
  }
  const slug = await freeSlug(name, async (candidate) =>
    Boolean(await tx.$count(artist, eq(artist.slug, candidate))),
  );
  const [created] = await tx
    .insert(artist)
    .values({ name, slug, ...pictures })
    .returning();
  if (!created) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  }
  return { row: created, linked: false };
}

async function resolveSong(
  tx: Transaction,
  artistId: string,
  input: ArrangementInput["song"],
) {
  if ("id" in input) {
    const found = await tx.query.song.findFirst({ where: { id: input.id } });
    if (!found) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Song not found" });
    }
    if (found.artistId !== artistId) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Song belongs to another artist",
      });
    }
    return found;
  }
  const [existing] = await tx
    .select()
    .from(song)
    .where(
      and(
        eq(song.artistId, artistId),
        eq(sql`lower(${song.title})`, input.title.toLowerCase()),
      ),
    );
  if (existing) {
    return existing;
  }
  const slug = await freeSlug(input.title, async (candidate) =>
    Boolean(
      await tx.$count(
        song,
        and(eq(song.artistId, artistId), eq(song.slug, candidate)),
      ),
    ),
  );
  const [created] = await tx
    .insert(song)
    .values({ artistId, title: input.title, slug })
    .returning();
  if (!created) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  }
  return created;
}

/** The instruments of a recording are heard only by who gave it: a copy goes without them. */
async function ownRecording(
  tx: Transaction,
  recording: SongRecording | null,
  userId: string,
): Promise<SongRecording | null> {
  const id = recording?.transcriptionId;
  const owned =
    id &&
    (await tx.$count(
      transcription,
      and(eq(transcription.id, id), eq(transcription.userId, userId)),
    ));
  return recording && id && !owned
    ? { ...recording, transcriptionId: null }
    : recording;
}

/**
 * Creates or updates an arrangement, creating the artist and the song when they are new
 * (matched case-insensitively). An artist picked from Deezer is checked with Deezer and gets its
 * pictures; when Deezer fails, the typed name is used. Blocking parse errors reject the save;
 * warnings do not.
 */
export async function saveArrangement(
  db: Database,
  search: SearchIndex,
  params: { authorId: string; input: ArrangementInput; arrangementId?: string },
  sources: ArtistSources = noArtistSources,
) {
  const { authorId, input, arrangementId } = params;
  const { doc, diagnostics } = parse(input.content);
  const errors = [...diagnostics, ...validate(doc, input.rhythms)].filter(
    (diagnostic) => diagnostic.severity === "error",
  );
  if (errors.length > 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: errors.map((e) => `${e.line}:${e.col} ${e.message}`).join("\n"),
    });
  }

  // Outside the transaction: an outside request must not hold a connection and its locks.
  const deezer =
    "deezerId" in input.artist
      ? await sources
          .getDeezerArtist(input.artist.deezerId)
          .catch((error: unknown) => {
            console.error(
              "Deezer lookup failed; creating the artist by name",
              error,
            );
            return null;
          })
      : null;

  const saved = await db.transaction(async (tx) => {
    const { row: artistRow, linked: artistLinked } = await resolveArtist(
      tx,
      input.artist,
      deezer,
    );
    const songRow = await resolveSong(tx, artistRow.id, input.song);
    const chords = chordList(doc);
    const values = {
      songId: songRow.id,
      content: input.content,
      rhythms: input.rhythms,
      chords,
      key: input.key || null,
      capo: input.capo,
      tempo: input.tempo,
      notes: input.notes,
      tuning: input.tuning,
      voicings: Object.fromEntries(
        Object.entries(input.voicings).flatMap(([chord, shape]) => {
          const key = chordKey(chord);
          return key && chords.includes(key) ? [[key, shape] as const] : [];
        }),
      ),
      zenMode: input.zenMode,
      ...(input.parts && { parts: input.parts }),
      ...(input.recording !== undefined && {
        recording: await ownRecording(tx, input.recording, authorId),
      }),
      ...(input.status && { status: input.status }),
    };

    // Computed from what the row will hold: an app without parts leaves the stored ones in place.
    const summary = (parts: SongPart[]) => ({
      ...summarizeSong({ ...values, doc, parts }),
      summaryVersion: SUMMARY_VERSION,
    });

    let id = arrangementId;
    let leftArtistId: string | null = null;
    if (id) {
      const existing = await tx.query.arrangement.findFirst({ where: { id } });
      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Arrangement not found",
        });
      }
      if (existing.authorId !== authorId) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      await tx
        .update(arrangement)
        .set({ ...values, ...summary(input.parts ?? existing.parts) })
        .where(eq(arrangement.id, id));
      // Renamed: the song it was under may have nothing else.
      if (existing.songId !== songRow.id) {
        const [left] = await tx
          .select({ artistId: song.artistId })
          .from(song)
          .where(eq(song.id, existing.songId));
        leftArtistId = left?.artistId ?? null;
        await dropEmptySong(tx, existing.songId);
      }
    } else {
      const [created] = await tx
        .insert(arrangement)
        .values({ ...values, ...summary(input.parts ?? []), authorId })
        .returning({ id: arrangement.id });
      id = created?.id;
    }
    if (!id) {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
    }
    return {
      id,
      artistSlug: artistRow.slug,
      songSlug: songRow.slug,
      artistId: artistRow.id,
      artistEnriched: artistRow.enrichedAt !== null,
      artistLinked,
      leftArtistId,
    };
  });

  await syncArrangement(db, search, saved.id);
  if (saved.artistLinked) {
    await syncArtist(db, search, saved.artistId);
  }
  if (saved.leftArtistId && saved.leftArtistId !== saved.artistId) {
    await syncArtistDoc(db, search, saved.leftArtistId);
  }
  return saved;
}
