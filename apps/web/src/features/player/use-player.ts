"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { type PlayerState, SongPlayer } from "./engine";

export function useSongPlayer(): SongPlayer {
  const [player] = useState(() => new SongPlayer());
  useEffect(() => () => player.dispose(), [player]);
  return player;
}

/** Renders only when the picked value changes; pick plain values, not new objects. */
export function usePlayerState<T>(
  player: SongPlayer,
  pick: (state: PlayerState) => T,
): T {
  return useSyncExternalStore(
    player.subscribe,
    () => pick(player.getState()),
    () => pick(SongPlayer.initial()),
  );
}
