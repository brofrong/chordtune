"use client";

import { useMemo } from "react";

import type { SongActionHooks } from "@/features/song/use-song-actions";
import { useOnline } from "@/lib/network";

import { enqueuePlayed } from "./offline-store";

/** Plays made offline wait in a queue. */
export function useOfflineHooks(): SongActionHooks {
  const online = useOnline();
  return useMemo(
    () => ({
      online,
      queuePlayed: (id, times) => enqueuePlayed(id, times),
    }),
    [online],
  );
}
