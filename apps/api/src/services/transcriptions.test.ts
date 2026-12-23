import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import type { Database } from "../db";
import { transcription } from "../db/schema";
import { noopSearch } from "../search";
import { createTestDb, createUser } from "../test/db";
import { fakeTranscriber } from "../test/transcriber";
import { transcriptionFiles } from "../transcription-files";
import { saveArrangement } from "./save-arrangement";
import { createTranscriber } from "./transcriber-client";
import {
  createTranscriptions,
  MAX_ACTIVE,
  MAX_PER_DAY,
  MAX_UPLOAD_BYTES,
  STALE_AFTER,
  UPLOAD_LOST_AFTER,
} from "./transcriptions";

const link = (n: number) =>
  `https://youtu.be/video${String(n).padStart(6, "0")}`;
const DRAFT = {
  version: 1,
  title: "Группа крови",
  beats: [0, 0.5],
  tracks: [],
};

let db: Database;
let owner: string;
let fake: ReturnType<typeof fakeTranscriber>;
let time: number;

/** A process of the API: a second one shares nothing but the database. */
const start = () =>
  createTranscriptions({
    db,
    transcriber: createTranscriber({ url: fake.url, token: fake.token }),
    now: () => new Date(time),
    titleOf: async (video) =>
      video === "video000007" ? "Кино - Кукушка" : null,
  });
let service: ReturnType<typeof start>;

const later = (ms: number) => {
  time += ms;
};
const row = async (id: string) => {
  const [found] = await db
    .select()
    .from(transcription)
    .where(eq(transcription.id, id));
  return found;
};
const jobOf = async (id: string) => {
  const job = fake.jobs.get((await row(id))?.jobId ?? "");
  if (!job) {
    throw new Error("No job");
  }
  return job;
};
const upload = (text: string, name = "Кино - Кукушка.mp3") => ({
  name,
  type: "audio/mpeg",
  size: null,
  body: new Blob([text]).stream(),
});
/** The transcription, already sent to the transcriber. */
const create = async (n = 1) => {
  const { id } = await service.createFromUrl(owner, link(n));
  await service.sync();
  return id;
};

beforeEach(async () => {
  time = Date.parse("2026-12-24T00:00:00Z");
  db = await createTestDb();
  owner = await createUser(db, "owner");
  fake = fakeTranscriber();
  service = start();
});
afterEach(() => fake.stop());

describe("a link", () => {
  test("goes from the queue to a stored draft", async () => {
    const id = await create();
    const job = await jobOf(id);
    expect(job.url).toBe("https://www.youtube.com/watch?v=video000001");

    Object.assign(job, { status: "running", stage: "separate", progress: 0.4 });
    await service.sync();
    expect(await service.list(owner)).toMatchObject([
      { id, status: "running", stage: "separate", progress: 0.4, song: null },
    ]);

    Object.assign(job, { status: "done", progress: 1, draft: DRAFT });
    await service.sync();
    expect(await service.byId(owner, id)).toMatchObject({
      status: "done",
      title: "Группа крови",
      draft: DRAFT,
    });
    expect((await service.list(owner))[0]).not.toHaveProperty("draft");
  });

  test("is called by the name of the video as soon as that is known", async () => {
    const named = await create(7);
    const nameless = await create(8);
    await Bun.sleep(20);
    expect((await row(named))?.title).toBe("Кино - Кукушка");
    expect((await row(nameless))?.title).toBe("youtu.be/video000008");
  });

  test("text Postgres has no place for does not leave the draft behind", async () => {
    const id = await create();
    Object.assign(await jobOf(id), {
      status: "done",
      draft: { ...DRAFT, title: "Кук\0ушка", lyrics: [{ text: "ку\ud800" }] },
    });
    await service.sync();
    expect(await row(id)).toMatchObject({ status: "done", title: "Кукушка" });
  });

  test("must be YouTube", async () => {
    await expect(
      service.createFromUrl(owner, "http://127.0.0.1/secret"),
    ).rejects.toMatchObject({ message: "not-youtube" });
    expect(fake.jobs.size).toBe(0);
  });

  test("given twice is one transcription, until it fails", async () => {
    const id = await create();
    expect((await service.createFromUrl(owner, link(1))).id).toBe(id);
    Object.assign(await jobOf(id), { status: "failed", error: "Нет звука" });
    await service.sync();
    expect(await service.byId(owner, id)).toMatchObject({
      status: "failed",
      error: "Нет звука",
    });
    expect((await service.createFromUrl(owner, link(1))).id).not.toBe(id);
  });

  test("waits for a transcriber that is away and survives a restart of the API", async () => {
    fake.state.down = true;
    const id = await create();
    expect(await row(id)).toMatchObject({ status: "queued", jobId: null });

    service = start();
    fake.state.down = false;
    await service.sync();
    expect((await row(id))?.jobId).toBe("job-1");
  });

  test("fails when the transcriber stays away", async () => {
    fake.state.down = true;
    const id = await create();
    later(STALE_AFTER + 1000);
    await service.sync();
    expect(await row(id)).toMatchObject({
      status: "failed",
      error: "transcriber-away",
    });
  });

  test("gets a full wait after the API itself was down for long", async () => {
    fake.state.down = true;
    const id = await create();
    later(STALE_AFTER * 5);
    service = start();
    await service.sync();
    expect(await row(id)).toMatchObject({ status: "queued" });
  });

  test("is sent again when the transcriber forgot the job, but not forever", async () => {
    const id = await create();
    fake.jobs.clear();
    await service.sync();
    await service.sync();
    expect(await row(id)).toMatchObject({ status: "queued", jobId: "job-2" });

    later(2 * 60 * 60_000);
    fake.jobs.clear();
    await service.sync();
    expect(await row(id)).toMatchObject({ status: "failed", error: "lost" });
  });

  test("refused by the transcriber fails with its reason", async () => {
    fake.state.refuse = "Видео недоступно";
    const id = await create();
    expect(await row(id)).toMatchObject({
      status: "failed",
      error: "Видео недоступно",
    });
  });
});

describe("a stuck job", () => {
  test("fails when it stops moving", async () => {
    const id = await create();
    Object.assign(await jobOf(id), { status: "running", stage: "notes" });
    await service.sync();
    later(STALE_AFTER - 1000);
    await service.sync();
    expect(await row(id)).toMatchObject({ status: "running" });
    later(2000);
    await service.sync();
    expect(await row(id)).toMatchObject({ status: "failed", error: "stale" });
  });

  test("may wait in the queue as long as it takes", async () => {
    const id = await create();
    for (let i = 0; i < 5; i++) {
      later(STALE_AFTER - 1000);
      await service.sync();
    }
    expect(await row(id)).toMatchObject({ status: "queued" });
  });
});

describe("limits", () => {
  test("a few at a time", async () => {
    for (let n = 0; n < MAX_ACTIVE; n++) {
      await create(n);
    }
    await expect(create(99)).rejects.toMatchObject({ message: "limit-active" });
    const other = await createUser(db, "other");
    await service.createFromUrl(other, link(99));
  });

  test("two requests at once cannot both take the last place", async () => {
    const results = await Promise.allSettled(
      [0, 1, 2, 3].map((n) => service.createFromUrl(owner, link(n))),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(
      MAX_ACTIVE,
    );
  });

  test("so many a day, and removing one gives no place back", async () => {
    for (let n = 0; n < MAX_PER_DAY; n++) {
      await service.remove(owner, await create(n));
    }
    await expect(create(99)).rejects.toMatchObject({ message: "limit-daily" });
    later(25 * 60 * 60_000);
    await create(99);
  });
});

describe("removing", () => {
  test("hides it and deletes the recording, later if the transcriber is away", async () => {
    const id = await create();
    fake.state.down = true;
    await service.remove(owner, id);
    expect(await service.list(owner)).toEqual([]);
    await expect(service.byId(owner, id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await service.sync();
    expect(fake.jobs.size).toBe(1);

    fake.state.down = false;
    later(60_000);
    await service.sync();
    expect(fake.jobs.size).toBe(0);
  });

  test("an account takes its recordings along", async () => {
    await create();
    await service.removeAll(owner);
    expect(fake.jobs.size).toBe(0);
  });

  test("is not for strangers", async () => {
    const id = await create();
    const other = await createUser(db, "other");
    await expect(service.remove(other, id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(service.byId(other, id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

test("links to the song made from it, only one's own", async () => {
  const id = await create();
  const other = await createUser(db, "other");
  const song = (authorId: string) =>
    saveArrangement(db, noopSearch, {
      authorId,
      input: {
        artist: { name: "Кино" },
        song: { title: "Группа крови" },
        content: "${Am}la",
        rhythms: [],
        capo: null,
        tempo: null,
        key: null,
        notes: "",
        tuning: "standard",
        voicings: {},
        zenMode: null,
      },
    });
  const theirs = await song(other);
  await expect(service.link(owner, id, theirs.id)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  const mine = await song(owner);
  await service.link(owner, id, mine.id);
  expect((await service.list(owner))[0]?.song).toEqual({
    id: mine.id,
    artistSlug: mine.artistSlug,
    songSlug: mine.songSlug,
  });
});

describe("files over HTTP", () => {
  /** The routes as `user` sees them. */
  const as = (user: string | null) =>
    transcriptionFiles({ transcriptions: service, userId: async () => user });
  const post = (
    user: string | null,
    body: string | Uint8Array<ArrayBuffer>,
    name = "Кино - Кукушка.mp3",
  ) =>
    as(user).request(`/?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": "audio/mpeg" },
      body,
    });

  test("an upload reaches the transcriber whole, with its name", async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(60_000));
    const response = await post(owner, bytes, 'a "b"\r\nКукушка.mp3');
    expect(response.status).toBe(200);
    const { id } = (await response.json()) as { id: string };
    const { file } = await jobOf(id);
    expect(file?.bytes).toEqual(bytes);
    expect(file?.type).toBe("audio/mpeg");
    expect(file?.name).toContain("Кукушка.mp3");
    expect((await row(id))?.title).toBe('a "b" Кукушка');
  });

  test("a file name may hold anything", async () => {
    const response = await post(owner, "abc", "Кук\0ушка.mp3");
    expect(response.status).toBe(200);
    expect((await service.list(owner))[0]?.title).toBe("Кукушка");
  });

  test("a failed upload leaves nothing behind", async () => {
    fake.state.down = true;
    const response = await post(owner, "abc");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "transcriber-away" });
    expect(await service.list(owner)).toEqual([]);
  });

  test("an upload cut off by a restart of the API does not hold a place for long", async () => {
    const [cut] = await db
      .insert(transcription)
      .values({
        userId: owner,
        title: "Кукушка",
        createdAt: new Date(time),
        updatedAt: new Date(time),
      })
      .returning();
    later(UPLOAD_LOST_AFTER - 1000);
    service = start();
    await service.sync();
    expect(await row(cut?.id ?? "")).toMatchObject({ status: "queued" });
    later(2000);
    await service.sync();
    expect(await row(cut?.id ?? "")).toMatchObject({
      status: "failed",
      error: "upload-lost",
    });
  });

  test("an empty file is refused", async () => {
    expect((await post(owner, new Uint8Array())).status).toBe(400);
    expect(await service.list(owner)).toEqual([]);
  });

  test("too much is cut off, announced or not", async () => {
    await expect(
      service.createFromFile(owner, {
        ...upload("abc"),
        size: MAX_UPLOAD_BYTES + 1,
      }),
    ).rejects.toMatchObject({ message: "too-large" });

    let sent = 0;
    const chunk = new Uint8Array(4 * 1024 * 1024);
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    await expect(
      service.createFromFile(owner, { ...upload(""), body: endless }),
    ).rejects.toMatchObject({ message: "too-large" });
    expect(sent).toBeLessThan(MAX_UPLOAD_BYTES * 1.2);
    expect(await service.list(owner)).toEqual([]);
  }, 30_000);

  test("guests may not upload or listen", async () => {
    expect((await post(null, "abc")).status).toBe(401);
    const id = await create();
    expect((await as(null).request(`/${id}/stems/bass.m4a`)).status).toBe(401);
  });

  test("stems come with ranges, for the owner only", async () => {
    const id = await create();
    const whole = await as(owner).request(`/${id}/stems/bass.m4a`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("audio/mp4");
    expect(await whole.text()).toBe("0123456789");
    // The browser keeps the answer: another account on the same device must not get it.
    expect(whole.headers.get("vary")).toBe("Cookie, Authorization");

    const part = await as(owner).request(`/${id}/stems/bass.m4a`, {
      headers: { Range: "bytes=2-5" },
    });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await part.text()).toBe("2345");

    const other = await createUser(db, "other");
    for (const [user, name] of [
      [other, "bass.m4a"],
      [owner, "flute.m4a"],
      [owner, "..%2F..%2Fjobs"],
    ] as const) {
      expect((await as(user).request(`/${id}/stems/${name}`)).status).toBe(404);
    }
  });
});

test("a server without a transcriber says so", async () => {
  const none = createTranscriptions({ db, transcriber: null });
  expect(none.capabilities().audio).toBe(false);
  await expect(none.createFromUrl(owner, link(1))).rejects.toMatchObject({
    message: "transcriber-away",
  });
  await none.sync();
});
