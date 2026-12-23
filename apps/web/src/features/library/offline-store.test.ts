/// <reference types="bun" />

import "fake-indexeddb/auto";

import { beforeEach, describe, expect, test } from "bun:test";

import { openDB } from "idb";

import type { ArrangementView } from "@/lib/trpc";

import {
  claimDevice,
  enqueuePlayed,
  findOnDevice,
  flushQueue,
  forgetSong,
  getFile,
  getOffline,
  listOffline,
  listSaved,
  listVisited,
  offlineIds,
  pendingChanges,
  putFile,
  reconcileOffline,
  rememberVisited,
  removeOffline,
  resetOfflineStore,
  saveOffline,
} from "./offline-store";

const song = (id: string, title = id) =>
  ({ id, song: { title }, content: "${Am}la" }) as unknown as ArrangementView;

beforeEach(async () => {
  await resetOfflineStore();
});

test("what one account left to tell is not told to another", async () => {
  await claimDevice("alice");
  await saveOffline(song("a"));
  await removeOffline("a", { tellAccount: true });
  await enqueuePlayed("b");
  await saveOffline(song("c"), { pending: true });
  await claimDevice("alice");
  expect((await pendingChanges()).removed).toEqual(["a"]);

  await claimDevice("bob");
  // A song kept without an account goes to whoever signs in.
  expect(await pendingChanges()).toEqual({ saved: ["c"], removed: [] });
  const sent: string[] = [];
  await flushQueue(async (id) => void sent.push(id));
  expect(sent).toEqual([]);
});

describe("songs", () => {
  test("save, read, list newest first, remove", async () => {
    await saveOffline(song("a"));
    await Bun.sleep(2);
    await saveOffline(song("b"));
    expect((await getOffline("a"))?.id).toBe("a");
    expect(await getOffline("nope")).toBeNull();
    expect((await listOffline()).map((s) => s.id)).toEqual(["b", "a"]);
    await removeOffline("a");
    expect((await listOffline()).map((s) => s.id)).toEqual(["b"]);
  });

  test("saving again refreshes the copy and keeps its place and mark", async () => {
    await saveOffline(song("a", "old"), { pending: true });
    await Bun.sleep(2);
    await saveOffline(song("b"));
    await saveOffline(song("a", "new"));
    const saved = await listSaved();
    expect(saved.map((s) => [s.arrangement.song.title, s.pending])).toEqual([
      ["b", false],
      ["new", true],
    ]);
  });

  test("the size counts the song and the files kept for it", async () => {
    await saveOffline(song("a"));
    const [bare] = await listSaved();
    expect(bare?.size).toBeGreaterThan(20);
    const blob = new Blob(["12345"]);
    await putFile({ key: "stem:bass", blob, songId: "a" });
    await putFile({ key: "https://pic", blob, songId: null });
    expect((await listSaved())[0]?.size).toBe((bare?.size ?? 0) + 5);
    await removeOffline("a");
    expect(await getFile("stem:bass")).toBeNull();
    expect(await getFile("https://pic")).not.toBeNull();
  });
});

describe("reconcileOffline", () => {
  const listed = (id: string, day = 1) => ({
    id,
    updatedAt: new Date(Date.UTC(2026, 0, day)),
  });
  const copy = (id: string, day = 1) => ({
    ...song(id),
    updatedAt: listed(id, day).updatedAt,
  });

  test("drops what was unsaved elsewhere, asks for the new and the edited", async () => {
    await saveOffline(copy("same"));
    await saveOffline(copy("edited"));
    await saveOffline(copy("gone"));
    expect(
      await reconcileOffline([
        listed("same"),
        listed("edited", 2),
        listed("new"),
      ]),
    ).toEqual(["edited", "new"]);
    expect(await offlineIds()).toEqual(["edited", "same"]);
  });

  test("keeps songs the account has not heard of and ones saved after its list", async () => {
    await saveOffline(copy("guest"), { pending: true });
    await saveOffline(copy("late"));
    expect(await reconcileOffline([], Date.now() - 1000)).toEqual([]);
    expect(await offlineIds()).toEqual(["guest", "late"]);
  });

  test("does not bring back a song removed here", async () => {
    await saveOffline(copy("a"));
    await removeOffline("a", { tellAccount: true });
    expect(await reconcileOffline([listed("a")])).toEqual([]);
    expect((await pendingChanges()).removed).toEqual(["a"]);
  });
});

describe("opened songs", () => {
  test("only the latest are kept, the last one first", async () => {
    for (let i = 0; i < 32; i++) {
      await rememberVisited(song(`s${String(i).padStart(2, "0")}`));
      await Bun.sleep(1);
    }
    await rememberVisited(song("s05"));
    const ids = (await listVisited()).map((s) => s.id);
    expect(ids).toHaveLength(30);
    expect(ids.slice(0, 2)).toEqual(["s05", "s31"]);
    expect(ids).not.toContain("s01");
  });

  test("a song is found by id or address, the saved copy first", async () => {
    const at = (id: string, title: string) =>
      ({
        ...song(id, title),
        song: { title, slug: "creep" },
        artist: { slug: "radiohead" },
      }) as ArrangementView;
    await rememberVisited(at("a", "opened"));
    const address = { artist: "radiohead", song: "creep" };
    expect((await findOnDevice(address))?.song.title).toBe("opened");
    await saveOffline(at("a", "saved"));
    expect((await findOnDevice(address))?.song.title).toBe("saved");
    expect((await findOnDevice({ id: "a" }))?.song.title).toBe("saved");
    expect(await findOnDevice({ id: "b" })).toBeNull();
    expect(await findOnDevice({ artist: "radiohead", song: "no" })).toBeNull();
  });

  test("the owner's own arrangement of a song goes first, unless one is asked for", async () => {
    const by = (id: string, author: string) =>
      ({
        ...song(id),
        song: { id: "s", title: "Creep", slug: "creep" },
        artist: { slug: "radiohead" },
        author: { id: author },
      }) as ArrangementView;
    await saveOffline(by("a", "other"));
    await rememberVisited(by("b", "me"));
    const address = { artist: "radiohead", song: "creep" };
    expect((await findOnDevice(address))?.id).toBe("a");
    await claimDevice("me");
    expect((await findOnDevice(address))?.id).toBe("b");
    expect((await findOnDevice({ id: "a" }))?.id).toBe("b");
    expect((await findOnDevice({ id: "a", exact: true }))?.id).toBe("a");
  });

  test("a deleted song leaves nothing behind", async () => {
    await saveOffline(song("a"));
    await rememberVisited(song("a"));
    await enqueuePlayed("a");
    await enqueuePlayed("b");
    await forgetSong("a");
    expect(await findOnDevice({ id: "a" })).toBeNull();
    const sent: string[] = [];
    await flushQueue(async (id) => void sent.push(id));
    expect(sent).toEqual(["b"]);
  });
});

test("songs and plays of the first version of the store survive the upgrade", async () => {
  const old = await openDB("chordtune", 1, {
    upgrade(database) {
      database.createObjectStore("songs", { keyPath: "id" });
      database.createObjectStore("queue", {
        keyPath: "key",
        autoIncrement: true,
      });
    },
  });
  await old.put("songs", { id: "a", arrangement: song("a"), savedAt: 5 });
  await old.add("queue", { arrangementId: "a", times: 2 });
  old.close();

  const [saved] = await listSaved();
  expect(saved).toMatchObject({
    arrangement: { id: "a", tuning: "standard", parts: [], voicings: {} },
    pending: false,
  });
  expect(saved?.size).toBeGreaterThan(20);
  const sent: [string, number][] = [];
  await flushQueue(async (id, times) => {
    sent.push([id, times]);
  });
  expect(sent).toEqual([["a", 2]]);
  await rememberVisited(song("b"));
  expect(await listVisited()).toHaveLength(1);
});

describe("played queue", () => {
  test("plays of the same song go out as one request", async () => {
    await enqueuePlayed("a");
    await enqueuePlayed("a");
    await enqueuePlayed("a");
    await enqueuePlayed("b", 2);
    const sent: [string, number][] = [];
    await flushQueue(async (id, times) => {
      sent.push([id, times]);
    });
    expect(sent.sort((a, b) => a[0].localeCompare(b[0]))).toEqual([
      ["a", 3],
      ["b", 2],
    ]);
    const again: [string, number][] = [];
    await flushQueue(async (id, times) => {
      again.push([id, times]);
    });
    expect(again).toEqual([]);
  });

  test("a failed send keeps the plays for later", async () => {
    await enqueuePlayed("a");
    await flushQueue(async () => {
      throw new Error("offline");
    });
    const sent: [string, number][] = [];
    await flushQueue(async (id, times) => {
      sent.push([id, times]);
    });
    expect(sent).toEqual([["a", 1]]);
  });

  test("a song the server rejects is dropped and does not block the others", async () => {
    await enqueuePlayed("gone");
    await enqueuePlayed("b");
    const sent: [string, number][] = [];
    await flushQueue(
      async (id, times) => {
        if (id === "gone") {
          throw new Error("NOT_FOUND");
        }
        sent.push([id, times]);
      },
      { drop: (error) => (error as Error).message === "NOT_FOUND" },
    );
    expect(sent).toEqual([["b", 1]]);
    const again: string[] = [];
    await flushQueue(async (id) => {
      again.push(id);
    });
    expect(again).toEqual([]);
  });

  test("a network failure for one song still sends the others and keeps the failed one", async () => {
    await enqueuePlayed("a");
    await enqueuePlayed("b");
    const sent: string[] = [];
    await flushQueue(async (id) => {
      if (id === "a") {
        throw new Error("offline");
      }
      sent.push(id);
    });
    expect(sent).toEqual(["b"]);
    const again: string[] = [];
    await flushQueue(async (id) => {
      again.push(id);
    });
    expect(again).toEqual(["a"]);
  });

  test("more than 50 plays go out in chunks the API accepts", async () => {
    await enqueuePlayed("a", 60);
    const sent: number[] = [];
    await flushQueue(async (_id, times) => {
      sent.push(times);
    });
    expect(sent).toEqual([50, 10]);
  });
});
