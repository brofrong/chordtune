"use client";

import { TRPCClientError } from "@trpc/client";
import { useMemo } from "react";

import { useTRPCClient } from "@/lib/trpc";

import type { SavedSongsApi } from "./saved-songs";

/** Deleted or hidden, as opposed to a server or a network that failed. */
export function isGone(error: unknown): boolean {
  return (
    error instanceof TRPCClientError &&
    ["NOT_FOUND", "FORBIDDEN"].includes(error.data?.code)
  );
}

export function useSavedSongsApi(): SavedSongsApi {
  const client = useTRPCClient();
  return useMemo(
    () => ({
      save: (id) => client.arrangements.save.mutate({ id }),
      unsave: (id) => client.arrangements.unsave.mutate({ id }),
      index: () => client.library.savedIndex.query(),
      song: (id) => client.arrangements.byId.query({ id }),
      isGone,
    }),
    [client],
  );
}
