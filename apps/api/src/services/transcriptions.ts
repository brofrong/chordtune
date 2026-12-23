import { TRPCError } from "@trpc/server";
import { and, desc, eq, gt, inArray, isNotNull, isNull, or } from "drizzle-orm";

import type { Database } from "../db";
import { arrangement, artist, song, transcription, user } from "../db/schema";
import { youtubeId } from "../lib/youtube";
import {
  type Transcriber,
  TranscriberAway,
  TranscriberRefused,
  type Upload,
} from "./transcriber-client";

/** Lossless recordings of a long song still fit. */
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_ACTIVE = 2;
export const MAX_PER_DAY = 20;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A job that shows no life for this long has failed. */
export const STALE_AFTER = 30 * MINUTE;
/** An upload under way says so this often; one silent for `UPLOAD_LOST_AFTER` was cut off. */
const UPLOAD_BEAT = 20_000;
export const UPLOAD_LOST_AFTER = 2 * MINUTE;
/** A link whose job the transcriber forgot is sent again only while it is this young. */
const RESEND_WITHIN = 60 * MINUTE;
const PAUSE_WHEN_AWAY = 20_000;
const MAX_TITLE = 200;
const MAX_ERROR = 500;
const ACTIVE = ["queued", "running"] as const;

/**
 * Reasons of our own in `transcription.error` and in thrown messages, which the web app
 * translates. Any other text in `error` is the transcriber's own explanation.
 */
export type TranscriptionFault =
  | "not-youtube"
  | "limit-active"
  | "limit-daily"
  | "too-large"
  | "empty-file"
  | "transcriber-away"
  | "upload-lost"
  | "stale"
  | "lost";

const fault = (
  code: ConstructorParameters<typeof TRPCError>[0]["code"],
  message: TranscriptionFault,
) => new TRPCError({ code, message });

type Row = typeof transcription.$inferSelect;

/** Without what Postgres refuses to store: NUL and halves of surrogate pairs. */
const storable = (text: string) =>
  text.replaceAll("\0", "").replace(/\p{Surrogate}/gu, "");
const storableJson = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value), (_key, field: unknown) =>
    typeof field === "string" ? storable(field) : field,
  );

export type Transcriptions = ReturnType<typeof createTranscriptions>;

/**
 * Transcription jobs of the users. The table is the truth: `sync` moves every unfinished row one
 * step on, so jobs outlive restarts of the API and of the transcriber.
 */
export function createTranscriptions({
  db,
  transcriber,
  now = () => new Date(),
  titleOf = async () => null,
}: {
  db: Database;
  /** `null` when the server has none: nothing can be started. */
  transcriber: Transcriber | null;
  now?: () => Date;
  /** Names a video before it is downloaded; until then a row is called by its link. */
  titleOf?: (videoId: string) => Promise<string | null>;
}) {
  const startedAt = now();
  let awayUntil = 0;
  let syncing: Promise<void> | null = null;

  const service = () => {
    if (!transcriber) {
      throw fault("SERVICE_UNAVAILABLE", "transcriber-away");
    }
    return transcriber;
  };

  /** Inserts a row within the user's limits; the row lock keeps two requests from both fitting. */
  const reserve = (
    userId: string,
    values: Pick<Row, "title" | "youtubeId">,
  ): Promise<string> =>
    db.transaction(async (tx) => {
      await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, userId))
        .for("update");
      const mine = eq(transcription.userId, userId);
      const active = await tx.$count(
        transcription,
        and(
          mine,
          inArray(transcription.status, ACTIVE),
          isNull(transcription.removedAt),
        ),
      );
      if (active >= MAX_ACTIVE) {
        throw fault("TOO_MANY_REQUESTS", "limit-active");
      }
      const today = await tx.$count(
        transcription,
        and(mine, gt(transcription.createdAt, new Date(now().getTime() - DAY))),
      );
      if (today >= MAX_PER_DAY) {
        throw fault("TOO_MANY_REQUESTS", "limit-daily");
      }
      const [row] = await tx
        .insert(transcription)
        .values({ ...values, userId, createdAt: now(), updatedAt: now() })
        .returning({ id: transcription.id });
      if (!row) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      }
      return row.id;
    });

  const update = (id: string, values: Partial<Row>) =>
    db
      .update(transcription)
      .set({ updatedAt: now(), ...values })
      .where(eq(transcription.id, id));

  /** News of the job; the user may have removed the row while the transcriber was asked. */
  const report = (id: string, values: Partial<Row>) =>
    db
      .update(transcription)
      .set({ updatedAt: now(), ...values })
      .where(and(eq(transcription.id, id), isNull(transcription.removedAt)));

  const fail = (id: string, error: string) =>
    report(id, {
      status: "failed",
      error: storable(error).slice(0, MAX_ERROR),
    });

  /** Time the row had to show life while this process was there to see it. */
  const isStale = (row: Row) =>
    now().getTime() - Math.max(+row.updatedAt, +startedAt) > STALE_AFTER;

  /** Sends a link that has no job yet. */
  const send = async (row: Row) => {
    try {
      const jobId = await service().createFromUrl(
        `https://www.youtube.com/watch?v=${row.youtubeId}`,
      );
      await update(row.id, { jobId });
    } catch (error) {
      if (error instanceof TranscriberRefused) {
        await fail(row.id, error.message);
        return;
      }
      throw error;
    }
  };

  const check = async (row: Row, jobId: string) => {
    const job = await service().getJob(jobId);
    if (!job) {
      const young = now().getTime() - +row.createdAt < RESEND_WITHIN;
      if (row.youtubeId && young) {
        await report(row.id, { jobId: null, status: "queued", stage: null });
      } else {
        await fail(row.id, "lost");
      }
      return;
    }
    if (job.status === "failed") {
      await fail(row.id, job.error || "lost");
      return;
    }
    if (job.status === "done") {
      if (typeof job.draft !== "object" || job.draft === null) {
        await fail(row.id, "lost");
        return;
      }
      const draft = storableJson(job.draft);
      const { title } = draft as { title?: unknown };
      await report(row.id, {
        status: "done",
        stage: null,
        progress: 1,
        error: null,
        draft,
        ...(typeof title === "string" &&
          title.trim() && { title: title.trim().slice(0, MAX_TITLE) }),
      });
      return;
    }
    const moved =
      job.status !== row.status ||
      job.stage !== row.stage ||
      Math.abs(job.progress - row.progress) > 1e-4;
    // Waiting in the transcriber's queue is fine for as long as it takes.
    if (moved || job.status === "queued") {
      await report(row.id, {
        status: job.status,
        stage: job.stage,
        progress: job.progress,
      });
    } else if (isStale(row)) {
      await fail(row.id, "stale");
    }
  };

  const step = async (row: Row) => {
    try {
      if (row.removedAt) {
        if (row.jobId) {
          await service().removeJob(row.jobId);
          await update(row.id, { jobId: null });
        }
      } else if (row.jobId) {
        await check(row, row.jobId);
      } else if (row.youtubeId) {
        await send(row);
      } else if (now().getTime() - +row.updatedAt > UPLOAD_LOST_AFTER) {
        await fail(row.id, "upload-lost");
      }
    } catch (error) {
      if (!(error instanceof TranscriberAway)) {
        console.error(`Transcription ${row.id} could not be synced`, error);
        return;
      }
      awayUntil = now().getTime() + PAUSE_WHEN_AWAY;
      if (!row.removedAt && isStale(row)) {
        await fail(row.id, "transcriber-away");
      }
    }
  };

  const syncOnce = async () => {
    const rows = await db
      .select()
      .from(transcription)
      .where(
        or(
          and(
            isNull(transcription.removedAt),
            inArray(transcription.status, ACTIVE),
          ),
          and(
            isNotNull(transcription.removedAt),
            isNotNull(transcription.jobId),
          ),
        ),
      );
    await Promise.all(rows.map(step));
  };

  const owned = async (userId: string, id: string) => {
    const [row] = await db
      .select()
      .from(transcription)
      .where(
        and(
          eq(transcription.id, id),
          eq(transcription.userId, userId),
          isNull(transcription.removedAt),
        ),
      );
    if (!row) {
      throw new TRPCError({ code: "NOT_FOUND" });
    }
    return row;
  };

  return {
    capabilities: () => ({
      audio: transcriber !== null,
      maxUploadBytes: MAX_UPLOAD_BYTES,
    }),

    /** The same link twice gives the same transcription, unless the first one failed. */
    async createFromUrl(userId: string, link: string) {
      const video = youtubeId(link);
      if (!video) {
        throw fault("BAD_REQUEST", "not-youtube");
      }
      service();
      const [known] = await db
        .select({ id: transcription.id })
        .from(transcription)
        .where(
          and(
            eq(transcription.userId, userId),
            eq(transcription.youtubeId, video),
            inArray(transcription.status, [...ACTIVE, "done"]),
            isNull(transcription.removedAt),
          ),
        );
      if (known) {
        return known;
      }
      const id = await reserve(userId, {
        title: `youtu.be/${video}`,
        youtubeId: video,
      });
      void titleOf(video)
        .then(
          (title) =>
            title &&
            // The transcriber may have been quicker, and its title is the better one.
            db
              .update(transcription)
              .set({ title: title.slice(0, MAX_TITLE) })
              .where(
                and(
                  eq(transcription.id, id),
                  inArray(transcription.status, ACTIVE),
                ),
              ),
        )
        .catch((error) => console.error("A video was left unnamed", error));
      // The row is safe now; whether the transcriber is there decides only how soon it starts.
      void this.sync();
      return { id };
    },

    /** Passes the file on as it arrives. Nothing is kept here, so a failed upload leaves no row. */
    async createFromFile(userId: string, upload: Upload) {
      const target = service();
      if (upload.size !== null && upload.size > MAX_UPLOAD_BYTES) {
        throw fault("PAYLOAD_TOO_LARGE", "too-large");
      }
      const id = await reserve(userId, {
        title:
          storable(upload.name)
            .replace(/\.\w{1,5}$/, "")
            .replace(/\s+/g, " ")
            .slice(0, MAX_TITLE) || "—",
        youtubeId: null,
      });
      let bytes = 0;
      const counted = upload.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > MAX_UPLOAD_BYTES) {
              controller.error(new Error("too large"));
            } else {
              controller.enqueue(chunk);
            }
          },
        }),
      );
      const beat = setInterval(
        () => void update(id, {}).catch(() => undefined),
        UPLOAD_BEAT,
      );
      try {
        const jobId = await target.createFromFile({ ...upload, body: counted });
        if (bytes === 0) {
          await target.removeJob(jobId).catch(() => undefined);
          throw fault("BAD_REQUEST", "empty-file");
        }
        // Also revives a row that another process took for a lost upload.
        await update(id, { jobId, status: "queued", error: null });
        return { id };
      } catch (error) {
        await db.delete(transcription).where(eq(transcription.id, id));
        if (bytes > MAX_UPLOAD_BYTES) {
          throw fault("PAYLOAD_TOO_LARGE", "too-large");
        }
        if (error instanceof TranscriberAway) {
          throw fault("SERVICE_UNAVAILABLE", "transcriber-away");
        }
        if (error instanceof TranscriberRefused) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        }
        throw error;
      } finally {
        clearInterval(beat);
      }
    },

    /** Newest first, without the drafts. */
    async list(userId: string) {
      const rows = await db
        .select({
          id: transcription.id,
          title: transcription.title,
          youtubeId: transcription.youtubeId,
          status: transcription.status,
          stage: transcription.stage,
          progress: transcription.progress,
          error: transcription.error,
          createdAt: transcription.createdAt,
          arrangementId: arrangement.id,
          artistSlug: artist.slug,
          songSlug: song.slug,
        })
        .from(transcription)
        .leftJoin(arrangement, eq(arrangement.id, transcription.arrangementId))
        .leftJoin(song, eq(song.id, arrangement.songId))
        .leftJoin(artist, eq(artist.id, song.artistId))
        .where(
          and(
            eq(transcription.userId, userId),
            isNull(transcription.removedAt),
          ),
        )
        .orderBy(desc(transcription.createdAt))
        .limit(30);
      return rows.map(({ arrangementId, artistSlug, songSlug, ...row }) => ({
        ...row,
        song:
          arrangementId && artistSlug && songSlug
            ? { id: arrangementId, artistSlug, songSlug }
            : null,
      }));
    },

    async byId(userId: string, id: string) {
      const {
        userId: _user,
        jobId: _job,
        updatedAt: _updated,
        removedAt: _removed,
        ...row
      } = await owned(userId, id);
      return row;
    },

    /** Hides it at once; the recording is deleted from the transcriber as soon as it answers. */
    async remove(userId: string, id: string) {
      await owned(userId, id);
      await update(id, { removedAt: now(), draft: null });
      void this.sync();
    },

    /** Deletes the user's recordings with the account; its rows go with the user. */
    async removeAll(userId: string) {
      const rows = await db
        .select({ jobId: transcription.jobId })
        .from(transcription)
        .where(
          and(eq(transcription.userId, userId), isNotNull(transcription.jobId)),
        );
      await Promise.all(
        rows.map(async ({ jobId }) => {
          try {
            await transcriber?.removeJob(jobId ?? "");
          } catch (error) {
            // Not a reason to keep the account.
            console.error(`Transcriber kept the job ${jobId}`, error);
          }
        }),
      );
    },

    /** Remembers the song made from the draft. */
    async link(userId: string, id: string, arrangementId: string) {
      await owned(userId, id);
      const [target] = await db
        .select({ authorId: arrangement.authorId })
        .from(arrangement)
        .where(eq(arrangement.id, arrangementId));
      if (target?.authorId !== userId) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      await update(id, { arrangementId });
    },

    /** A separated instrument of the recording, for the user who gave it. */
    async stem(userId: string, id: string, name: string, headers: Headers) {
      const { jobId } = await owned(userId, id);
      if (!jobId) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      try {
        return await service().getStem(jobId, name, headers);
      } catch (error) {
        if (error instanceof TranscriberAway) {
          throw fault("SERVICE_UNAVAILABLE", "transcriber-away");
        }
        throw error;
      }
    },

    /** One step for every unfinished job. Calls that come while it runs share its result. */
    async sync() {
      if (!transcriber || now().getTime() < awayUntil) {
        return;
      }
      syncing ??= syncOnce()
        .catch((error: unknown) =>
          console.error("Transcriptions could not be synced", error),
        )
        .finally(() => {
          syncing = null;
        });
      await syncing;
    },

    /** Keeps syncing until the returned function is called. */
    watch(everyMs = 3_000) {
      let timer: ReturnType<typeof setTimeout>;
      const tick = async () => {
        await this.sync();
        timer = setTimeout(tick, everyMs);
      };
      timer = setTimeout(tick, 0);
      return () => clearTimeout(timer);
    },
  };
}
