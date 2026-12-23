"use client";

import { useRef } from "react";

import type { SongPlayer } from "@/features/player/engine";
import { cn } from "@/lib/utils";

import { type Paint, useStage } from "./stage";

/** Less than this is a tap, not a drag. */
const TAP_PX = 6;

/**
 * The picture itself is the way through the song: drag it, tap it, or use the arrow keys when it
 * has the focus.
 */
export function StageCanvas({
  player,
  paint,
  label,
  scrub,
  onTap,
  className,
}: {
  player: SongPlayer;
  paint: Paint;
  /** What the picture is, for those who do not see it. */
  label: string;
  /** Bars for a drag of so many pixels. */
  scrub?: (dx: number, dy: number, box: DOMRect) => number;
  /** A tap in the canvas's own pixels; without it a tap plays and pauses. */
  onTap?: (x: number, y: number, box: DOMRect) => void;
  className?: string;
}) {
  const canvas = useStage(player, paint);
  const drag = useRef<{
    x: number;
    y: number;
    bar: number;
    moved: boolean;
    playing: boolean;
  } | null>(null);

  return (
    <canvas
      ref={canvas}
      aria-label={label}
      role="img"
      className={cn(
        "absolute inset-0 size-full touch-none select-none",
        scrub ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        className,
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          bar: player.position(),
          moved: false,
          playing: player.getState().playing,
        };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || !scrub) {
          return;
        }
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!start.moved && Math.hypot(dx, dy) < TAP_PX) {
          return;
        }
        if (!start.moved) {
          start.moved = true;
          player.pause();
        }
        player.seek(
          start.bar +
            scrub(dx, dy, event.currentTarget.getBoundingClientRect()),
        );
      }}
      onPointerUp={(event) => {
        const start = drag.current;
        drag.current = null;
        if (!start) {
          return;
        }
        if (start.moved) {
          if (start.playing) {
            void player.play();
          }
        } else if (onTap) {
          const box = event.currentTarget.getBoundingClientRect();
          onTap(event.clientX - box.left, event.clientY - box.top, box);
        } else {
          player.toggle();
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    />
  );
}
