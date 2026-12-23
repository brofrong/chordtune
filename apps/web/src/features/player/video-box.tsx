"use client";

import { useEffect, useRef } from "react";

import type { SongPlayer } from "./engine";

/**
 * The original recording in YouTube's own player. It stays in sight and uncovered while it
 * sounds, at least 200 px on a side: these are the rules of YouTube.
 */
export function VideoBox({ player }: { player: SongPlayer }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    player.setVideoBox(box.current);
    return () => player.setVideoBox(null);
  }, [player]);
  return (
    <div
      ref={box}
      className="fixed right-3 bottom-[calc(7.75rem+env(safe-area-inset-bottom))] z-20 h-50 w-60 overflow-hidden rounded-2xl bg-surface-2 shadow-lg md:right-6 md:bottom-24 md:w-[356px] print:hidden"
    />
  );
}
