"use client";

import {
  motion,
  type MotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { useEffect } from "react";

import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { GAUGE_RANGE_CENTS, type TuneZone } from "./reading";

const WIDTH = 320;
/** Room for the sun's halo above the arc; the box ends where the arc does. */
const TOP = -14;
const HEIGHT = 118;
const CX = WIDTH / 2;
const CY = 168;
const RADIUS = 146;
const SWEEP_DEG = 62;

/** Rounds to 0.01 of a viewBox unit: Math.sin/cos can differ in the last bit between the server
 * and the browser, and full-precision attributes would then fail hydration. */
const round = (value: number) => Math.round(value * 100) / 100;

export function polar(cents: number, radius: number) {
  const clamped = Math.max(
    -GAUGE_RANGE_CENTS,
    Math.min(GAUGE_RANGE_CENTS, cents),
  );
  const angle = ((clamped / GAUGE_RANGE_CENTS) * SWEEP_DEG * Math.PI) / 180;
  return {
    x: round(CX + radius * Math.sin(angle)),
    y: round(CY - radius * Math.cos(angle)),
  };
}

const TICKS = Array.from(
  { length: (2 * GAUGE_RANGE_CENTS) / 5 + 1 },
  (_, i) => i * 5 - GAUGE_RANGE_CENTS,
);

export function TunerGauge({
  cents,
  zone,
  active,
}: {
  cents: MotionValue<number>;
  zone: TuneZone | null;
  active: boolean;
}) {
  const reduced = useReducedMotion();
  // Without a reading the sun goes home to the centre.
  const pull = useSpring(0, { stiffness: 170, damping: 26 });
  useEffect(() => {
    const target = active ? 1 : 0;
    if (reduced) {
      pull.jump(target);
    } else {
      pull.set(target);
    }
  }, [active, reduced, pull]);
  const position = useTransform(() => polar(cents.get() * pull.get(), RADIUS));
  const x = useTransform(position, (point) => point.x);
  const y = useTransform(position, (point) => point.y);
  const inTune = active && zone === "in";
  const sun = cn(
    "transition-[fill] duration-300",
    inTune ? "fill-tune-in" : "fill-sun",
  );

  return (
    <svg
      viewBox={`0 ${TOP} ${WIDTH} ${HEIGHT}`}
      className="w-full overflow-visible"
      role="img"
      aria-hidden
    >
      {TICKS.map((value) => {
        const outer = polar(value, RADIUS);
        const inner = polar(
          value,
          RADIUS - (value === 0 ? 12 : value % 10 === 0 ? 10 : 5),
        );
        return (
          <line
            key={value}
            x1={outer.x}
            y1={outer.y}
            x2={inner.x}
            y2={inner.y}
            className={cn("stroke-foreground", value !== 0 && "opacity-40")}
            strokeWidth={value === 0 ? 3 : 1.4}
            strokeLinecap="round"
          />
        );
      })}
      {/* Keeps the ticks from showing through the dimmed sun. */}
      <motion.circle cx={x} cy={y} r={17} className="fill-background" />
      <g
        className={cn(
          "transition-opacity duration-300",
          !active && "opacity-45",
        )}
      >
        <motion.circle
          cx={x}
          cy={y}
          initial={false}
          animate={{ r: inTune ? 33 : 27 }}
          transition={reduced ? { duration: 0 } : spring.soft}
          className={sun}
          fillOpacity={0.22}
        />
        <motion.circle cx={x} cy={y} r={17} className={sun} />
      </g>
    </svg>
  );
}
