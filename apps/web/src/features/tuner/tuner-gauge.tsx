"use client";

import { motion, type MotionValue, useTransform } from "motion/react";

import { cn } from "@/lib/utils";

import { gaugePosition, type TuneZone } from "./reading";

const TICKS = [-50, -25, -10, 10, 25, 50];
/** The marker's middle stays this far from the ends of the scale, percent of its width. */
const REACH = 45;

const ZONE_FILL: Record<TuneZone, string> = {
  in: "bg-tune-in",
  near: "bg-tune-near",
  off: "bg-tune-off",
};

/**
 * A scale with a ring in the middle to bring the marker into: flat on the left, sharp on the
 * right. `inverted` is its look on the green of a tuned string.
 */
export function TunerGauge({
  cents,
  zone,
  live,
  inverted = false,
}: {
  cents: MotionValue<number>;
  /** Null before the first note. */
  zone: TuneZone | null;
  live: boolean;
  inverted?: boolean;
}) {
  const position = useTransform(cents, gaugePosition);
  const left = useTransform(position, (at) => `${50 + at * REACH}%`);
  const trailLeft = useTransform(
    position,
    (at) => `${50 + Math.min(0, at) * REACH}%`,
  );
  const trailWidth = useTransform(position, (at) => `${Math.abs(at) * REACH}%`);
  const fill = inverted ? "bg-background" : zone && ZONE_FILL[zone];

  return (
    <div aria-hidden className="relative h-14 w-full md:h-16">
      <div
        className={cn(
          "absolute inset-x-0 top-1/2 h-4 -translate-y-1/2 rounded-full",
          inverted ? "bg-background/15" : "bg-surface-2",
        )}
      />
      {TICKS.map((tick) => (
        <span
          key={tick}
          className={cn(
            "absolute top-1/2 h-1.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
            inverted ? "bg-background/40" : "bg-muted-foreground/60",
          )}
          style={{ left: `${50 + gaugePosition(tick) * REACH}%` }}
        />
      ))}
      {zone && zone !== "in" && !inverted && (
        <motion.div
          className={cn(
            "absolute top-1/2 h-4 -translate-y-1/2 opacity-40 transition-colors duration-200",
            fill,
          )}
          style={{ left: trailLeft, width: trailWidth }}
        />
      )}
      <div
        className={cn(
          "absolute top-1/2 left-1/2 h-14 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 transition-colors duration-200 md:h-16 md:w-14",
          inverted
            ? "border-background"
            : zone === "in"
              ? "border-tune-in"
              : "border-muted-foreground/60",
        )}
      />
      {zone && (
        <motion.div
          className={cn(
            "absolute top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[background-color,opacity] duration-200 md:size-10",
            fill,
            !live && "opacity-60",
          )}
          style={{ left }}
        />
      )}
    </div>
  );
}
