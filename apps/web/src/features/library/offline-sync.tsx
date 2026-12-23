"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useSession } from "@/features/auth/use-session";
import { isNetworkError } from "@/features/song/play-route";
import { useOnline } from "@/lib/network";
import { useTRPC, useTRPCClient } from "@/lib/trpc";

import { claimDevice, flushQueue, OFFLINE_SONGS_KEY } from "./offline-store";
import { syncSaved } from "./saved-songs";
import { useSavedSongsApi } from "./use-saved-songs-api";

function isUnauthorized(error: unknown): boolean {
  return (
    (error as { data?: { code?: string } } | null)?.data?.code ===
    "UNAUTHORIZED"
  );
}

/**
 * Whenever the app starts, the connection comes back or a guest signs in: send plays queued
 * offline, then bring the saved songs of the device and the account together.
 */
export function OfflineSync() {
  const client = useTRPCClient();
  const trpc = useTRPC();
  const api = useSavedSongsApi();
  const queryClient = useQueryClient();
  const online = useOnline();
  const userId = useSession().data?.user.id;

  useEffect(() => {
    if (!online || !userId) {
      return;
    }
    let cancelled = false;
    const sync = async () => {
      await claimDevice(userId);
      // A song the server rejects (deleted, gone private) is dropped from the queue; network
      // failures keep it. The saved list syncs regardless of how the queue went.
      void flushQueue(
        async (id, times) => {
          await client.arrangements.played.mutate({ id, times });
        },
        { drop: (error) => !isNetworkError(error) && !isUnauthorized(error) },
      );
      await syncSaved(api);
    };
    sync()
      .catch((error: unknown) => {
        // Whatever is left is picked up on the next start or connection.
        console.warn("Saved songs are not in step yet", error);
      })
      .finally(() => {
        if (!cancelled) {
          void queryClient.invalidateQueries({ queryKey: OFFLINE_SONGS_KEY });
          void queryClient.invalidateQueries(trpc.library.pathFilter());
        }
      });
    return () => {
      cancelled = true;
    };
  }, [online, userId, api, client, queryClient, trpc]);

  return null;
}
