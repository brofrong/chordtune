import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from "idb";

import type { ArrangementView } from "@/lib/trpc";

const DB_NAME = "chordtune";

/** Query keys of what is read from here; invalidate them after a change. */
export const OFFLINE_SONGS_KEY = ["offline-songs"];
export const VISITED_SONGS_KEY = ["visited-songs"];

type StoredSong = {
  id: string;
  arrangement: ArrangementView;
  savedAt: number;
  /** Bytes on the device; missing in copies saved before it was counted. */
  size?: number;
  /** Saved here only, by a guest or offline: the account does not know yet. */
  pending?: boolean;
};
type QueuedPlay = { key?: number; arrangementId: string; times: number };
type VisitedSong = {
  id: string;
  arrangement: ArrangementView;
  visitedAt: number;
};
type StoredFile = {
  /** An address or another unique name. */
  key: string;
  blob: Blob;
  /** The song the file is kept for; `null` when several may share it. */
  songId: string | null;
};

interface OfflineSchema extends DBSchema {
  songs: { key: string; value: StoredSong };
  queue: { key: number; value: QueuedPlay };
  /** Songs taken off this device while the account could not be told. */
  removed: { key: string; value: { id: string } };
  /** Songs opened lately: they open again without a network, and head the songs page. */
  visited: {
    key: string;
    value: VisitedSong;
    indexes: { visitedAt: number };
  };
  /** Pictures of artists and the original sound of the owner's own songs. */
  files: { key: string; value: StoredFile; indexes: { songId: string } };
}

const DB_VERSION = 2;
/** How many opened songs the device remembers without being asked to save them. */
const MAX_VISITED = 30;

/**
 * Copies saved before tunings, voicings and parts existed lack those fields.
 *
 * `ArrangementView` declares `tuning`/`voicings`/`zenMode` as always present (Task 4 made them
 * required), so a copy of its properties ahead of the spread would make TS flag the leading
 * literals as dead code (TS2783) even though older IndexedDB records genuinely lack them at
 * runtime. Defaulting with `??` after the spread sidesteps that false positive while keeping the
 * same behaviour: an existing value (including `voicings: {}` or `zenMode: null`) always wins.
 */
export function withSongDefaults(
  arrangement: ArrangementView,
): ArrangementView {
  return {
    ...arrangement,
    tuning: arrangement.tuning ?? "standard",
    voicings: arrangement.voicings ?? {},
    zenMode: arrangement.zenMode ?? null,
    parts: arrangement.parts ?? [],
    recording: arrangement.recording ?? null,
  };
}

let connection: Promise<IDBPDatabase<OfflineSchema>> | null = null;

function db() {
  connection ??= openDB<OfflineSchema>(DB_NAME, DB_VERSION, {
    // Steps run one after another, so any older version ends up here with its songs in place.
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore("songs", { keyPath: "id" });
        database.createObjectStore("queue", {
          keyPath: "key",
          autoIncrement: true,
        });
      }
      if (oldVersion < 2) {
        database.createObjectStore("removed", { keyPath: "id" });
        database
          .createObjectStore("visited", { keyPath: "id" })
          .createIndex("visitedAt", "visitedAt");
        database
          .createObjectStore("files", { keyPath: "key" })
          .createIndex("songId", "songId");
      }
    },
    // A newer version of the site opened in another tab waits for this connection to close.
    blocking() {
      void connection?.then((open) => open.close());
      connection = null;
    },
    terminated() {
      connection = null;
    },
  }).catch((error: unknown) => {
    // Private windows may refuse storage; the next call tries again.
    connection = null;
    throw error;
  });
  return connection;
}

/** Drops everything; for tests. */
export async function resetOfflineStore() {
  const open = connection;
  connection = null;
  (await open)?.close();
  await deleteDB(DB_NAME);
}

function sizeOf(arrangement: ArrangementView): number {
  return new Blob([JSON.stringify(arrangement)]).size;
}

/**
 * Puts a copy on the device, or refreshes the one there keeping its place. `pending` marks a song
 * the account has not saved yet; leaving it out keeps the mark as it was.
 */
export async function saveOffline(
  arrangement: ArrangementView,
  { pending }: { pending?: boolean } = {},
) {
  const tx = (await db()).transaction(["songs", "removed"], "readwrite");
  const songs = tx.objectStore("songs");
  const known = await songs.get(arrangement.id);
  await songs.put({
    id: arrangement.id,
    arrangement,
    savedAt: known?.savedAt ?? Date.now(),
    size: sizeOf(arrangement),
    pending: pending ?? known?.pending ?? false,
  });
  await tx.objectStore("removed").delete(arrangement.id);
  await tx.done;
}

/** `tellAccount`: the account still lists the song and must be told later. */
export async function removeOffline(
  id: string,
  { tellAccount = false }: { tellAccount?: boolean } = {},
) {
  const tx = (await db()).transaction(
    ["songs", "removed", "files"],
    "readwrite",
  );
  const songs = tx.objectStore("songs");
  const known = await songs.get(id);
  await songs.delete(id);
  // A song the account never had needs no telling.
  if (tellAccount && !known?.pending) {
    await tx.objectStore("removed").put({ id });
  }
  const files = tx.objectStore("files");
  for (const key of await files.index("songId").getAllKeys(id)) {
    await files.delete(key);
  }
  await tx.done;
}

export async function isOffline(id: string): Promise<boolean> {
  return (await (await db()).count("songs", id)) > 0;
}

export async function offlineIds(): Promise<string[]> {
  return (await db()).getAllKeys("songs");
}

export async function getOffline(id: string): Promise<ArrangementView | null> {
  const found = (await (await db()).get("songs", id))?.arrangement;
  return found ? withSongDefaults(found) : null;
}

export type SongAddress =
  /** Without `exact` it is the song behind the id, not this arrangement of it. */
  { id: string; exact?: boolean } | { artist: string; song: string };

/**
 * The song on the device by its id or its address: the saved copy, or else the opened one. Like on
 * the site, the owner's own arrangement of the song goes before the others.
 */
export async function findOnDevice(
  address: SongAddress,
): Promise<ArrangementView | null> {
  const database = await db();
  const known =
    "id" in address
      ? ((await database.get("songs", address.id)) ??
        (await database.get("visited", address.id)))
      : null;
  if ("id" in address && address.exact) {
    return known ? withSongDefaults(known.arrangement) : null;
  }
  const same = ({ arrangement: { artist, song } }: StoredSong | VisitedSong) =>
    "id" in address
      ? known && song.id === known.arrangement.song.id
      : artist?.slug === address.artist && song.slug === address.song;
  const copies = [
    ...(await database.getAll("songs")),
    ...(await database.getAll("visited")),
  ].filter(same);
  const user = deviceOwner();
  const found =
    copies.find(
      ({ arrangement }) => user !== null && arrangement.author?.id === user,
    ) ??
    known ??
    copies[0];
  return found ? withSongDefaults(found.arrangement) : null;
}

/** Saved songs, newest first. */
export async function listOffline(): Promise<ArrangementView[]> {
  return (await listSaved()).map((song) => song.arrangement);
}

export type SavedSong = {
  arrangement: ArrangementView;
  size: number;
  pending: boolean;
};

/** Saved songs with what they take on the device, newest first. */
export async function listSaved(): Promise<SavedSong[]> {
  const tx = (await db()).transaction(["songs", "files"]);
  const songs = await tx.objectStore("songs").getAll();
  const files = new Map<string, number>();
  for await (const { value } of tx.objectStore("files")) {
    if (value.songId) {
      files.set(value.songId, (files.get(value.songId) ?? 0) + value.blob.size);
    }
  }
  return songs
    .sort((a, b) => b.savedAt - a.savedAt)
    .map(({ id, arrangement, size, pending = false }) => ({
      arrangement: withSongDefaults(arrangement),
      size: (size ?? sizeOf(arrangement)) + (files.get(id) ?? 0),
      pending,
    }));
}

const OWNER_KEY = "chordtune.offline-owner";
let owner: string | null = null;

/** Whose account was signed in here last; known without a network. */
function deviceOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY) ?? owner;
  } catch {
    // Storage may be refused; then it is known until the page is closed.
    return owner;
  }
}

/**
 * Called before the device and the account are brought together. Songs removed and played while
 * another account was signed in are that account's news: here they would take songs away from this
 * one. Songs saved without an account stay for whoever signs in.
 */
export async function claimDevice(userId: string) {
  owner = deviceOwner();
  if (owner !== null && owner !== userId) {
    const tx = (await db()).transaction(["removed", "queue"], "readwrite");
    await tx.objectStore("removed").clear();
    await tx.objectStore("queue").clear();
    await tx.done;
  }
  owner = userId;
  try {
    localStorage.setItem(OWNER_KEY, userId);
  } catch {
    // As above.
  }
}

/** What the account has to be told about: songs saved and removed without it. */
export async function pendingChanges() {
  const database = await db();
  const [songs, removed] = await Promise.all([
    database.getAll("songs"),
    database.getAllKeys("removed"),
  ]);
  return {
    // Oldest first, so the account keeps the order they were saved in.
    saved: songs
      .filter((song) => song.pending)
      .sort((a, b) => a.savedAt - b.savedAt)
      .map((song) => song.id),
    removed,
  };
}

/** The account knows about this song now, whichever way it was changed. */
export async function settleChange(id: string) {
  const tx = (await db()).transaction(["songs", "removed"], "readwrite");
  const song = await tx.objectStore("songs").get(id);
  if (song?.pending) {
    await tx.objectStore("songs").put({ ...song, pending: false });
  }
  await tx.objectStore("removed").delete(id);
  await tx.done;
}

/**
 * Compares the device with the account's list: drops songs unsaved elsewhere and returns the ids to
 * download, the missing ones and those edited since. `since` is when the list was asked for: a song
 * saved here after that is newer than the list, not absent from it.
 */
export async function reconcileOffline(
  server: { id: string; updatedAt: Date }[],
  since = Date.now(),
): Promise<string[]> {
  const database = await db();
  const songs = await database.getAll("songs");
  const removed = new Set(await database.getAllKeys("removed"));
  const listed = new Set(server.map((song) => song.id));
  for (const { id, pending, savedAt } of songs) {
    if (!listed.has(id) && !pending && savedAt <= since) {
      await removeOffline(id);
    }
  }
  const have = new Map(
    songs.map((song) => [song.id, song.arrangement.updatedAt]),
  );
  return server
    .filter(({ id, updatedAt }) => {
      const copy = have.get(id);
      // Removed here a moment ago: the account just has not heard yet.
      if (removed.has(id)) {
        return false;
      }
      return !copy || new Date(copy).getTime() !== updatedAt.getTime();
    })
    .map((song) => song.id);
}

/** Remembers an opened song, so it opens again without a network. */
export async function rememberVisited(arrangement: ArrangementView) {
  const tx = (await db()).transaction("visited", "readwrite");
  await tx.store.put({
    id: arrangement.id,
    arrangement,
    visitedAt: Date.now(),
  });
  const keys = await tx.store.index("visitedAt").getAllKeys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_VISITED))) {
    await tx.store.delete(key);
  }
  await tx.done;
}

/** A deleted song leaves nothing on the device: no copy, no trace among the opened, no plays. */
export async function forgetSong(id: string) {
  await removeOffline(id);
  const tx = (await db()).transaction(["visited", "queue"], "readwrite");
  await tx.objectStore("visited").delete(id);
  const queue = tx.objectStore("queue");
  for (const play of await queue.getAll()) {
    if (play.arrangementId === id && play.key !== undefined) {
      await queue.delete(play.key);
    }
  }
  await tx.done;
}

/** Opened songs, the last one first. */
export async function listVisited(): Promise<ArrangementView[]> {
  const visited = await (await db()).getAllFromIndex("visited", "visitedAt");
  return visited.reverse().map((song) => withSongDefaults(song.arrangement));
}

export async function putFile(file: StoredFile) {
  await (await db()).put("files", file);
}

export async function getFile(key: string): Promise<Blob | null> {
  return (await (await db()).get("files", key))?.blob ?? null;
}

/** Files kept for one song by their keys. */
export async function songFiles(songId: string): Promise<Map<string, Blob>> {
  const files = await (await db()).getAllFromIndex("files", "songId", songId);
  return new Map(files.map((file) => [file.key, file.blob]));
}

export async function enqueuePlayed(arrangementId: string, times = 1) {
  await (await db()).add("queue", { arrangementId, times });
}

/** The API accepts at most this many plays per request. */
const MAX_PLAYS_PER_REQUEST = 50;

/**
 * Sends queued plays, one song at a time in chunks the API accepts. A song whose request fails
 * keeps its unsent plays for the next attempt, unless `drop` says the server rejected it for good
 * (e.g. the song was deleted); either way the other songs still go out.
 */
export async function flushQueue(
  send: (arrangementId: string, times: number) => Promise<void>,
  options: { drop?: (error: unknown) => boolean } = {},
) {
  const database = await db();
  const queued = await database.getAll("queue");
  const bySong = new Map<string, { times: number; keys: number[] }>();
  for (const play of queued) {
    const entry = bySong.get(play.arrangementId) ?? { times: 0, keys: [] };
    entry.times += play.times;
    if (play.key !== undefined) {
      entry.keys.push(play.key);
    }
    bySong.set(play.arrangementId, entry);
  }

  for (const [arrangementId, { times, keys }] of bySong) {
    let left = times;
    try {
      while (left > 0) {
        const chunk = Math.min(left, MAX_PLAYS_PER_REQUEST);
        await send(arrangementId, chunk);
        left -= chunk;
      }
    } catch (error) {
      if (options.drop?.(error)) {
        left = 0;
      }
    }
    if (left === times) {
      continue;
    }
    // Replace this song's entries with what is still unsent.
    const tx = database.transaction("queue", "readwrite");
    await Promise.all([
      ...keys.map((key) => tx.store.delete(key)),
      ...(left > 0 ? [tx.store.add({ arrangementId, times: left })] : []),
      tx.done,
    ]);
  }
}
