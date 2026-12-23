"use client";

import type { Rig } from "@chordtune/audio";
import { parseRig } from "@chordtune/audio";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { useSession } from "@/features/auth/use-session";
import { useTRPC, useTRPCClient } from "@/lib/trpc";

import {
  drop,
  merge,
  NO_TONES,
  type OwnTone,
  ownTonesStore,
  put,
  sent,
} from "./own-tones";
import { withOutput } from "./tone";

const none = () => NO_TONES;
/** When the account's answer that is already merged came: an old one would undo later saves. */
let mergedAt = 0;

type Client = ReturnType<typeof useTRPCClient>;

/** Sends one tone, or its removal. Without a connection it waits for the next visit. */
async function send(client: Client, id: string, onSent: () => void) {
  const { tones, removed } = ownTonesStore.get();
  const tone = tones.find((each) => each.id === id);
  try {
    if (tone) {
      const { name, rig, updatedAt } = tone;
      await client.rigs.save.mutate({ id, name, rig, updatedAt });
    } else if (removed.includes(id)) {
      await client.rigs.remove.mutate({ id });
    }
    // Changed again meanwhile: that change is on its way by itself.
    const now = ownTonesStore.get().tones.find((each) => each.id === id);
    if (now?.updatedAt === tone?.updatedAt) {
      ownTonesStore.set(sent(ownTonesStore.get(), id));
    }
    onSent();
  } catch {
    // Stays on the list of the unsent.
  }
}

/** The player's saved tones: on the device at once, in the account when there is one. */
export function useOwnTones() {
  const { tones } = useSyncExternalStore(
    ownTonesStore.subscribe,
    ownTonesStore.get,
    none,
  );
  const trpc = useTRPC();
  const client = useTRPCClient();
  const signedIn = Boolean(useSession().data);
  const queries = useQueryClient();
  const { data: account, dataUpdatedAt } = useQuery({
    ...trpc.rigs.list.queryOptions(),
    enabled: signedIn,
  });

  // An answer that left the account before the change must not be merged after it.
  const refresh = useCallback(
    () => void queries.invalidateQueries(trpc.rigs.list.queryFilter()),
    [queries, trpc],
  );

  useEffect(() => {
    if (!account || dataUpdatedAt <= mergedAt) return;
    mergedAt = dataUpdatedAt;
    const theirs = account.flatMap(
      ({ id, name, rig, updatedAt }): OwnTone[] => {
        try {
          return [{ id, name, updatedAt, rig: withOutput(parseRig(rig)) }];
        } catch {
          // Saved by a newer version of the site.
          return [];
        }
      },
    );
    ownTonesStore.set(merge(ownTonesStore.get(), theirs));
    const { unsent, removed } = ownTonesStore.get();
    for (const id of [...unsent, ...removed]) void send(client, id, refresh);
  }, [account, client, dataUpdatedAt, refresh]);

  const actions = useMemo(
    () => ({
      /** Saves under `id`, or as a new tone. Returns the id. */
      save: (name: string, rig: Rig, id: string = crypto.randomUUID()) => {
        ownTonesStore.set(
          put(ownTonesStore.get(), { id, name, rig, updatedAt: Date.now() }),
        );
        if (signedIn) void send(client, id, refresh);
        return id;
      },
      remove: (id: string) => {
        ownTonesStore.set(drop(ownTonesStore.get(), id));
        if (signedIn) void send(client, id, refresh);
      },
    }),
    [client, refresh, signedIn],
  );
  return { tones, signedIn, ...actions };
}
