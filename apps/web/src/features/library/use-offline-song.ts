"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useSession } from "@/features/auth/use-session";
import { useOnline } from "@/lib/network";
import { type ArrangementView, useTRPC } from "@/lib/trpc";

import {
  isOffline,
  OFFLINE_SONGS_KEY,
  VISITED_SONGS_KEY,
} from "./offline-store";
import { dropSong, keepSong, songOpened } from "./saved-songs";
import { useSavedSongsApi } from "./use-saved-songs-api";

/**
 * Whether the song is kept on this device, and the switch for it. Works for guests and without a
 * network; an account learns about the change at once or when it can. Also remembers the song as
 * opened and keeps its saved copy fresh.
 */
export function useOfflineSong(
  arrangement: ArrangementView,
  { preview = false }: { preview?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  const api = useSavedSongsApi();
  const online = useOnline();
  const signedIn = Boolean(useSession().data?.user);
  const [busy, setBusy] = useState(false);
  const { id } = arrangement;
  const key = [...OFFLINE_SONGS_KEY, "has", id];
  const saved = useQuery({
    queryKey: key,
    queryFn: () => isOffline(id),
    networkMode: "always",
    enabled: !preview,
  });

  const latest = useRef(arrangement);
  useEffect(() => {
    latest.current = arrangement;
  });
  useEffect(() => {
    if (preview) {
      return;
    }
    songOpened(latest.current)
      .then(() =>
        queryClient.invalidateQueries({ queryKey: VISITED_SONGS_KEY }),
      )
      .catch(() => {});
  }, [id, preview, queryClient]);

  const toggle = async () => {
    const next = !saved.data;
    if (busy || preview) {
      return !next;
    }
    setBusy(true);
    queryClient.setQueryData(key, next);
    try {
      const account = signedIn && online ? api : null;
      await (next ? keepSong(arrangement, account) : dropSong(id, account));
      void queryClient.invalidateQueries(trpc.library.pathFilter());
      return next;
    } catch (error) {
      queryClient.setQueryData(key, !next);
      throw error;
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: OFFLINE_SONGS_KEY });
    }
  };

  return { saved: saved.data ?? false, busy, toggle };
}
