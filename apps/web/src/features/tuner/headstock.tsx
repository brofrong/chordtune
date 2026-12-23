"use client";

import { midiToHz, midiToNoteName, type Tuning } from "@chordtune/audio";
import {
  motion,
  type MotionValue,
  useAnimationFrame,
  useReducedMotion,
} from "motion/react";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import {
  HEADSTOCK_HEIGHT,
  HEADSTOCK_WIDTH,
  headstockPegs,
  NUT_Y,
  pegRadius,
} from "./headstock-layout";
import { stringNumber } from "./reading";
import type { ReadingView } from "./use-tuner-reading";

const NUT_LEFT = HEADSTOCK_WIDTH / 2 - 62;
const NUT_WIDTH = 124;
const MAX_SWING = 11;
const MAX_BEAT_HZ = 5;

const ZONE_FILL = {
  in: "fill-tune-in",
  near: "fill-tune-near",
  off: "fill-tune-off",
} as const;
const ZONE_STROKE = {
  in: "stroke-tune-in",
  near: "stroke-tune-near",
  off: "stroke-tune-off",
} as const;

/** The guitar's own headstock: which peg to turn, what is tuned already and what is left. */
export function Headstock({
  tuning,
  a4,
  view,
  cents,
  tuned,
  nextIndex,
  lockedIndex,
  onPeg,
  className,
}: {
  tuning: Tuning;
  a4: number;
  view: ReadingView | null;
  cents: MotionValue<number>;
  tuned: ReadonlySet<number>;
  /** The string to go on with; its peg calls. */
  nextIndex: number | null;
  lockedIndex: number | null;
  onPeg: (index: number) => void;
  className?: string;
}) {
  const t = useTranslations("tuner");
  const count = tuning.strings.length;
  const pegs = headstockPegs(count);
  const radius = pegRadius(count);
  const activeIndex = view?.stringIndex ?? null;

  return (
    <svg
      viewBox={`0 0 ${HEADSTOCK_WIDTH} ${HEADSTOCK_HEIGHT}`}
      className={cn("max-w-full select-none", className)}
      role="group"
      aria-label={t("strings")}
    >
      {/* The shafts go into the wood, so they are drawn first; none shows through a faded peg. */}
      {pegs.map((peg, index) => (
        <rect
          key={index}
          x={peg.side === "left" ? peg.x + radius : HEADSTOCK_WIDTH - 128}
          y={peg.y - 5}
          width={80 - radius}
          height={10}
          className="fill-surface-2"
        />
      ))}
      <path
        d={`M133 ${HEADSTOCK_HEIGHT} V${NUT_Y + 4} Q112 236 108 206 L99 34 Q98 6 127 10 Q195 30 263 10 Q292 6 291 34 L282 206 Q278 236 257 ${NUT_Y + 4} V${HEADSTOCK_HEIGHT} Z`}
        className="fill-neck"
      />
      <rect
        x={NUT_LEFT}
        y={NUT_Y - 4}
        width={NUT_WIDTH}
        height={8}
        rx={3}
        className="fill-neck-string"
      />
      <line
        x1={NUT_LEFT}
        x2={NUT_LEFT + NUT_WIDTH}
        y1={HEADSTOCK_HEIGHT - 6}
        y2={HEADSTOCK_HEIGHT - 6}
        className="stroke-neck-string opacity-40"
        strokeWidth={2.5}
      />
      {pegs.map((peg, index) => {
        const midi = tuning.strings[index] as number;
        const { name } = midiToNoteName(midi);
        const active = index === activeIndex;
        const isTuned = tuned.has(index);
        const locked = index === lockedIndex;
        const next = index === nextIndex && !active;
        const faded = lockedIndex != null && !locked;
        const lit = active && view ? view.zone : isTuned ? "in" : null;
        return (
          <g
            // Index as key: strings are positional and can repeat a note.
            key={index}
            className={cn(
              "transition-opacity duration-300",
              faded && "opacity-40",
            )}
          >
            <path
              d={`M${peg.postX} ${peg.y} L${peg.nutX} ${NUT_Y}`}
              className={cn(
                "fill-none transition-[stroke] duration-200",
                lit ? ZONE_STROKE[lit] : "stroke-neck-string",
                !lit && "opacity-60",
              )}
              strokeWidth={peg.width}
            />
            <RingingString
              x={peg.nutX}
              width={peg.width}
              hz={midiToHz(midi, a4)}
              cents={cents}
              ringing={active && view?.live === true}
              className={cn(
                "transition-[stroke] duration-200",
                lit ? ZONE_STROKE[lit] : "stroke-neck-string",
                !lit && "opacity-60",
              )}
            />
            <circle
              cx={peg.postX}
              cy={peg.y}
              r={7}
              className={cn(
                "transition-[fill] duration-200",
                lit ? ZONE_FILL[lit] : "fill-neck-string",
              )}
            />
            <g
              role="button"
              tabIndex={0}
              aria-pressed={locked}
              aria-label={t("peg", {
                number: stringNumber(index, count),
                note: name,
                state: isTuned ? "tuned" : "open",
              })}
              onClick={() => onPeg(index)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onPeg(index);
                }
              }}
              className="group/peg cursor-pointer outline-none"
            >
              <circle cx={peg.x} cy={peg.y} r={radius + 8} fill="transparent" />
              {next && (
                <circle
                  cx={peg.x}
                  cy={peg.y}
                  r={radius + 5}
                  strokeWidth={3}
                  className="animate-pulse fill-none stroke-chord motion-reduce:animate-none"
                />
              )}
              <circle
                cx={peg.x}
                cy={peg.y}
                r={radius + 5}
                strokeWidth={3}
                className={cn(
                  "fill-none stroke-transparent group-focus-visible/peg:stroke-ring",
                  locked && "stroke-chord",
                )}
              />
              <motion.circle
                cx={peg.x}
                cy={peg.y}
                initial={false}
                animate={{ r: active ? radius + 1 : radius }}
                transition={spring.pop}
                strokeWidth={3}
                className={cn(
                  "transition-[fill,stroke] duration-200",
                  active && view
                    ? cn(ZONE_FILL[view.zone], ZONE_STROKE[view.zone])
                    : isTuned
                      ? "fill-background stroke-tune-in"
                      : "fill-surface-2 stroke-surface-2",
                )}
              />
              <text
                x={peg.x}
                y={peg.y}
                textAnchor="middle"
                dominantBaseline="central"
                className={cn(
                  "font-semibold",
                  active
                    ? "fill-background"
                    : isTuned
                      ? "fill-tune-in"
                      : "fill-foreground",
                )}
                fontSize={radius * 0.82}
              >
                {name}
              </text>
              {isTuned && (
                <motion.g
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={spring.pop}
                >
                  <circle
                    cx={peg.x + radius * 0.74}
                    cy={peg.y - radius * 0.74}
                    r={10}
                    strokeWidth={2.5}
                    className="fill-tune-in stroke-background"
                  />
                  <path
                    d={`M${peg.x + radius * 0.74 - 4} ${peg.y - radius * 0.74} l3 3.2 l5 -6`}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="fill-none stroke-background"
                  />
                </motion.g>
              )}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The string over the neck. Off pitch it swells and thins as two strings a little apart do, just
 * as fast as they would beat; the closer to the note the slower, and in tune it stands still.
 */
function RingingString({
  x,
  width,
  hz,
  cents,
  ringing,
  className,
}: {
  x: number;
  width: number;
  hz: number;
  cents: MotionValue<number>;
  ringing: boolean;
  className: string;
}) {
  const reduced = useReducedMotion();
  const line = useRef<SVGPathElement>(null);
  const blur = useRef<SVGPathElement>(null);
  const swing = useRef(0);
  const phase = useRef(0);

  useAnimationFrame((_, delta) => {
    if (reduced || (!ringing && swing.current === 0)) {
      return;
    }
    const off = Math.abs(cents.get());
    const beatHz = Math.min(MAX_BEAT_HZ, (off * hz) / 1731);
    phase.current += (delta / 1000) * beatHz * Math.PI;
    const target = ringing
      ? Math.min(MAX_SWING, Math.max(0, (off - 1.5) * 1.6))
      : 0;
    swing.current += (target - swing.current) * Math.min(1, delta / 120);
    if (!ringing && swing.current < 0.05) {
      swing.current = 0;
    }
    const wide = swing.current * Math.abs(Math.cos(phase.current)) * 2;
    line.current?.setAttribute("d", bow(x, 0));
    blur.current?.setAttribute("d", `${bow(x, wide)} ${bow(x, -wide)}`);
  });

  return (
    <>
      <path
        ref={blur}
        d=""
        strokeWidth={width * 0.7}
        className={cn("fill-none", className)}
      />
      <path
        ref={line}
        d={bow(x, 0)}
        strokeWidth={width}
        className={cn("fill-none", className)}
      />
    </>
  );
}

function bow(x: number, by: number): string {
  const middle = (NUT_Y + HEADSTOCK_HEIGHT) / 2;
  return `M${x} ${NUT_Y} Q${(x + by).toFixed(2)} ${middle} ${x} ${HEADSTOCK_HEIGHT}`;
}
