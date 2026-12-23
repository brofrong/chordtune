"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import { toDb } from "./gear";
import { type Levels, readLevels } from "./live-rig";

const FLOOR_DB = -54;
const FALL_PER_SEC = 26;
const CLIP_HOLD_MS = 1500;

type Frame = {
  /** 0…1 of the scale, falling smoothly. */
  input: number;
  output: number;
  clipped: boolean;
  levels: Levels;
};

const listeners = new Set<(frame: Frame) => void>();
let running = 0;

/** One loop for everything that moves with the sound; it stands still when nobody looks. */
function onFrame(listener: (frame: Frame) => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    const shown = { input: FLOOR_DB, output: FLOOR_DB };
    let clippedAt = Number.NEGATIVE_INFINITY;
    let before = performance.now();
    const step = (now: number) => {
      const fall = ((now - before) / 1000) * FALL_PER_SEC;
      before = now;
      const levels = readLevels();
      if (levels.clipped) clippedAt = now;
      for (const side of ["input", "output"] as const) {
        shown[side] = Math.max(
          FLOOR_DB,
          toDb(levels[side]),
          shown[side] - fall,
        );
      }
      const scale = (db: number) => Math.min(1, 1 - db / FLOOR_DB);
      const frame: Frame = {
        input: scale(shown.input),
        output: scale(shown.output),
        clipped: now - clippedAt < CLIP_HOLD_MS,
        levels,
      };
      for (const each of listeners) each(frame);
      running = requestAnimationFrame(step);
    };
    running = requestAnimationFrame(step);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) cancelAnimationFrame(running);
  };
}

export function useLevels(listener: (frame: Frame) => void) {
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => onFrame((frame) => latest.current(frame)), []);
}

/** Upright level: the notch is where hard strums should reach. */
export function LevelBar({
  side,
  className,
}: {
  side: "input" | "output";
  className?: string;
}) {
  const bar = useRef<HTMLSpanElement>(null);
  useLevels((frame) => {
    const node = bar.current;
    if (!node) return;
    // The same property as in the class: a `transform` would be multiplied by it.
    node.style.scale = `1 ${frame[side].toFixed(3)}`;
    const hot = side === "input" ? frame.clipped : frame.levels.limiting > 3;
    node.dataset.hot = String(hot);
  });
  return (
    <span
      aria-hidden
      className={cn(
        "relative block w-2 overflow-hidden rounded-full bg-foreground/12",
        className,
      )}
    >
      <span
        ref={bar}
        className="absolute inset-0 origin-bottom scale-y-0 rounded-full bg-tune-in data-[hot=true]:bg-led"
      />
      {side === "input" && (
        <span className="absolute inset-x-0 top-[18.5%] h-0.5 bg-background" />
      )}
    </span>
  );
}
