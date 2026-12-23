"use client";

import { useSyncExternalStore } from "react";

import { INITIAL_STATE, type LiveState, liveStore } from "./live-state";

const initial = () => INITIAL_STATE;

/** Everything about the live guitar that can be drawn. Light: does not load the engine. */
export function useLiveState(): LiveState {
  return useSyncExternalStore(liveStore.subscribe, liveStore.get, initial);
}
