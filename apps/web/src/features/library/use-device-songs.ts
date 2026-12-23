"use client";

import { useQuery } from "@tanstack/react-query";

import {
  listSaved,
  listVisited,
  OFFLINE_SONGS_KEY,
  offlineIds,
  VISITED_SONGS_KEY,
} from "./offline-store";

const LOCAL = { networkMode: "always", staleTime: 30_000 } as const;

/** Songs saved on this device, newest first. */
export function useSavedSongs() {
  return useQuery({
    queryKey: OFFLINE_SONGS_KEY,
    queryFn: listSaved,
    ...LOCAL,
  });
}

/** Songs opened on this device, the last one first. */
export function useVisitedSongs() {
  return useQuery({
    queryKey: VISITED_SONGS_KEY,
    queryFn: listVisited,
    ...LOCAL,
  });
}

/** For marks in lists. */
export function useIsSaved(id: string): boolean {
  const ids = useQuery({
    queryKey: [...OFFLINE_SONGS_KEY, "ids"],
    queryFn: offlineIds,
    ...LOCAL,
  });
  return ids.data?.includes(id) ?? false;
}
