/// <reference types="bun" />

import "fake-indexeddb/auto";

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";

import type { ArrangementView } from "@/lib/trpc";

import {
  getFile,
  listOffline,
  listVisited,
  offlineIds,
  pendingChanges,
  resetOfflineStore,
  saveOffline,
} from "./offline-store";
import {
  dropSong,
  keepSong,
  type SavedSongsApi,
  songOpened,
  syncSaved,
} from "./saved-songs";

const EDITED = new Date("2026-01-01T00:00:00Z");
const song = (id: string, picture: string | null = null) =>
  ({
    id,
    song: { title: id, slug: id },
    artist: { slug: "kino", pictureSmallUrl: picture },
    content: "${Am}la",
    updatedAt: EDITED,
  }) as unknown as ArrangementView;

/** An account on a server that can be offline or miss songs. */
function account(saved: string[] = []) {
  const state = {
    saved: new Set(saved),
    deleted: new Set<string>(),
    online: true,
    downloads: [] as string[],
  };
  const answer = async <T>(id: string | null, value: () => T): Promise<T> => {
    if (!state.online) {
      throw new TypeError("Failed to fetch");
    }
    if (id && state.deleted.has(id)) {
      throw new Error("NOT_FOUND");
    }
    return value();
  };
  const api: SavedSongsApi = {
    save: (id) => answer(id, () => state.saved.add(id)),
    unsave: (id) => answer(id, () => state.saved.delete(id)),
    index: () =>
      answer(null, () =>
        [...state.saved].map((id) => ({ id, updatedAt: EDITED })),
      ),
    song: (id) =>
      answer(id, () => {
        state.downloads.push(id);
        return song(id);
      }),
    isGone: (error) => (error as Error).message === "NOT_FOUND",
  };
  return { state, api };
}

let warn: ReturnType<typeof spyOn>;
beforeEach(async () => {
  await resetOfflineStore();
  warn = spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

test("a guest's songs move to the account when they sign in", async () => {
  await keepSong(song("a"), null);
  await Bun.sleep(2);
  await keepSong(song("b"), null);
  const { state, api } = account(["c"]);
  await syncSaved(api);
  expect([...state.saved]).toEqual(["c", "a", "b"]);
  expect(await offlineIds()).toEqual(["a", "b", "c"]);
  // What is here already is not downloaded again.
  expect(state.downloads).toEqual(["c"]);
  expect(await pendingChanges()).toEqual({ saved: [], removed: [] });
});

test("changes made without a network reach the account later", async () => {
  const { state, api } = account(["old"]);
  await syncSaved(api);
  state.online = false;
  await keepSong(song("new"), api);
  await dropSong("old", api);
  expect(await offlineIds()).toEqual(["new"]);
  await expect(syncSaved(api)).rejects.toThrow("Failed to fetch");
  expect(await offlineIds()).toEqual(["new"]);

  state.online = true;
  await syncSaved(api);
  expect([...state.saved]).toEqual(["new"]);
  expect(await offlineIds()).toEqual(["new"]);
});

test("saved and removed by a guest leaves nothing to tell", async () => {
  await keepSong(song("a"), null);
  await dropSong("a", null);
  expect(await pendingChanges()).toEqual({ saved: [], removed: [] });
});

test("a deleted song does not stop the others", async () => {
  await keepSong(song("deleted"), null);
  await Bun.sleep(2);
  await keepSong(song("fine"), null);
  const { state, api } = account();
  state.deleted.add("deleted");
  await syncSaved(api);
  expect([...state.saved]).toEqual(["fine"]);
  expect(await offlineIds()).toEqual(["fine"]);
});

test("the artist's picture is kept too, and a failed one is no reason to fail", async () => {
  const get = spyOn(globalThis, "fetch").mockImplementation((async (
    url: string,
  ) => {
    if (url.includes("broken")) {
      throw new TypeError("Failed to fetch");
    }
    return new Response("picture");
  }) as unknown as typeof fetch);
  await keepSong(song("a", "https://cdn/a.jpg"), null);
  await keepSong(song("b", "https://cdn/broken.jpg"), null);
  await Bun.sleep(20);
  expect(await getFile("https://cdn/a.jpg")).not.toBeNull();
  expect(await getFile("https://cdn/broken.jpg")).toBeNull();
  expect(await offlineIds()).toEqual(["a", "b"]);
  get.mockRestore();
});

test("opening a song refreshes its saved copy and saves nothing new", async () => {
  await saveOffline({
    ...song("a"),
    me: { liked: true, saved: true, played: 3 },
  });
  await songOpened({ ...song("a"), content: "new", me: null });
  await songOpened(song("b"));
  expect(await listOffline()).toMatchObject([
    { id: "a", content: "new", me: { liked: true, played: 3 } },
  ]);
  expect((await listVisited()).map((s) => s.id).sort()).toEqual(["a", "b"]);
});
