"use client";

import type { FxSlot } from "@chordtune/audio";
import { useDeferredValue, useMemo } from "react";

import type { SoundFile } from "./file-store";
import { frequencyResponse, hzPosition } from "./response";

const WIDTH = 400;
const HEIGHT = 120;
const round = (value: number) => Math.round(value * 10) / 10;

/** What the device does to the sound from bass on the left to treble on the right. */
export function ResponseCurve({
  slot,
  cabinet = null,
  top,
  bottom,
  className,
}: {
  slot: FxSlot;
  cabinet?: SoundFile | null;
  /** dB at the edges of the drawing. */
  top: number;
  bottom: number;
  className?: string;
}) {
  const settled = useDeferredValue(slot);
  const path = useMemo(() => {
    const y = (db: number) =>
      round(
        Math.min(1.05, Math.max(-0.05, (top - db) / (top - bottom))) * HEIGHT,
      );
    return frequencyResponse(settled, cabinet)
      .map(({ at, db }, i) => `${i ? "L" : "M"}${round(at * WIDTH)} ${y(db)}`)
      .join("");
  }, [settled, cabinet, top, bottom]);
  const zero = (top / (top - bottom)) * HEIGHT;
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden
      className={className}
    >
      {[100, 1000, 10000].map((hz) => (
        <line
          key={hz}
          x1={hzPosition(hz) * WIDTH}
          x2={hzPosition(hz) * WIDTH}
          y1={0}
          y2={HEIGHT}
          stroke="currentColor"
          strokeOpacity={0.14}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <line
        x1={0}
        x2={WIDTH}
        y1={zero}
        y2={zero}
        stroke="currentColor"
        strokeOpacity={0.3}
        strokeDasharray="3 5"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={`${path}L${WIDTH} ${HEIGHT}L0 ${HEIGHT}Z`}
        fill="currentColor"
        fillOpacity={0.12}
      />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
