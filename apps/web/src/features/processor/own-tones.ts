import type { Rig } from "@chordtune/audio";

import { readTone } from "./tone-store";

/** A tone the player saved. Lives on the device and, when signed in, in the account. */
export type OwnTone = {
  id: string;
  name: string;
  rig: Rig;
  /** Milliseconds; the newer copy wins. */
  updatedAt: number;
};

export type OwnTones = {
  tones: readonly OwnTone[];
  /** Saved here and not in the account yet. */
  unsent: readonly string[];
  /** Removed here and still in the account. */
  removed: readonly string[];
};

export const NO_TONES: OwnTones = { tones: [], unsent: [], removed: [] };
const STORAGE_KEY = "chordtune.processor.own";

export function readOwnTones(value: unknown): OwnTones {
  if (typeof value !== "object" || value === null) return NO_TONES;
  const { tones, unsent, removed } = value as Record<string, unknown>;
  const ids = (list: unknown) =>
    Array.isArray(list)
      ? list.filter((id): id is string => typeof id === "string")
      : [];
  return {
    tones: Array.isArray(tones)
      ? tones.flatMap((saved: unknown) => {
          const tone = readTone(saved);
          const { id, updatedAt } = (saved ?? {}) as Record<string, unknown>;
          return tone?.name && typeof id === "string"
            ? {
                id,
                name: tone.name,
                rig: tone.rig,
                updatedAt: typeof updatedAt === "number" ? updatedAt : 0,
              }
            : [];
        })
      : [],
    unsent: ids(unsent),
    removed: ids(removed),
  };
}

const newestFirst = (tones: readonly OwnTone[]) =>
  tones.toSorted((a, b) => b.updatedAt - a.updatedAt);

export function put(own: OwnTones, tone: OwnTone): OwnTones {
  return {
    tones: newestFirst([...own.tones.filter(({ id }) => id !== tone.id), tone]),
    unsent: [...own.unsent.filter((id) => id !== tone.id), tone.id],
    removed: own.removed.filter((id) => id !== tone.id),
  };
}

export function drop(own: OwnTones, id: string): OwnTones {
  return {
    tones: own.tones.filter((tone) => tone.id !== id),
    unsent: own.unsent.filter((each) => each !== id),
    removed: [...own.removed.filter((each) => each !== id), id],
  };
}

export const sent = (own: OwnTones, id: string): OwnTones => ({
  ...own,
  unsent: own.unsent.filter((each) => each !== id),
  removed: own.removed.filter((each) => each !== id),
});

/**
 * The account's tones over the ones here. What has not been sent yet is kept unless the account
 * has something newer; what is gone from the account is gone here too.
 */
export function merge(own: OwnTones, account: readonly OwnTone[]): OwnTones {
  const mine = new Map(own.tones.map((tone) => [tone.id, tone]));
  const waiting = own.unsent.filter((id) => {
    const theirs = account.find((tone) => tone.id === id);
    return !theirs || theirs.updatedAt < (mine.get(id)?.updatedAt ?? 0);
  });
  return {
    tones: newestFirst([
      ...waiting.flatMap((id) => mine.get(id) ?? []),
      ...account.filter(
        ({ id }) => !waiting.includes(id) && !own.removed.includes(id),
      ),
    ]),
    unsent: waiting,
    removed: own.removed.filter((id) => account.some((tone) => tone.id === id)),
  };
}

let own: OwnTones | null = null;
const listeners = new Set<() => void>();

export const ownTonesStore = {
  get: (): OwnTones => {
    if (!own) {
      try {
        own = readOwnTones(
          JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"),
        );
      } catch {
        own = NO_TONES;
      }
    }
    return own;
  },
  set(next: OwnTones) {
    own = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: they last until the page is closed.
    }
    for (const listener of listeners) listener();
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
