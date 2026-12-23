import type { Stroke } from "@chordtune/chord-sheet";

import { cn } from "@/lib/utils";

import type { DrumLane, FretMark, Ink, Score } from "./ink";

/** Room before the first number of a bar, so it does not stick to the bar line. */
export const LEAD = 14;
/** One column of the shortest notes. */
const COLUMN = 16;
const STRING_GAP = 13;
const LANE_GAP = 11;
const ROLL_HEIGHT = 58;
const NOTE_HEIGHT = 7;

const LANES: DrumLane[] = ["cymbal", "tom", "snare", "kick"];

const left = (at: number) => `calc(${LEAD}px + (100% - ${LEAD}px) * ${at})`;

/** The narrowest a bar can be drawn, in px. */
export function staffWidth(ink: Ink | null): number {
  return ink ? Math.max(72, LEAD + ink.columns * COLUMN) : 72;
}

export function staffHeight({ kind, strings }: Score): number {
  return kind === "frets"
    ? strings * STRING_GAP
    : kind === "drums"
      ? LANES.length * LANE_GAP
      : kind === "pitches"
        ? ROLL_HEIGHT
        : 26;
}

const lines = (gap: number) => ({
  backgroundImage: "linear-gradient(var(--staff-line) 1px, transparent 1px)",
  backgroundSize: `100% ${gap}px`,
  backgroundPositionY: `${gap / 2}px`,
});

/**
 * One bar of the chosen part under its words. Everything is placed by shares of the bar, so the
 * staff takes the width the words give it without being measured.
 */
export function Staff({
  score,
  ink,
  sung = (ink?.sung.length ?? 0) > 0,
}: {
  score: Score;
  ink: Ink | null;
  /** Keep a line for the syllables, so staffs of a row stay level. */
  sung?: boolean;
}) {
  const { kind } = score;
  const height = staffHeight(score);
  return (
    <span aria-hidden className="block text-xs leading-none">
      {score.marked && (
        <span className="relative block h-3.5 text-[10px] text-muted-foreground">
          {ink?.notes.map(({ at, text }) => (
            <span
              key={`${at}:${text}`}
              className="absolute top-0 max-w-full truncate"
              style={{ left: `calc(${left(at)} - 4px)` }}
            >
              {text}
            </span>
          ))}
        </span>
      )}
      <span
        className={cn(
          "relative block [print-color-adjust:exact]",
          kind !== "strum" && "border-(--staff-line) border-x",
        )}
        style={{
          height,
          ...(kind === "frets"
            ? lines(STRING_GAP)
            : kind === "drums"
              ? lines(LANE_GAP)
              : kind === "pitches"
                ? lines(ROLL_HEIGHT / 2)
                : null),
        }}
      >
        {ink?.frets.map((mark) => (
          <Fret key={`${mark.at}:${mark.string}`} mark={mark} />
        ))}
        {ink?.drums.map(({ at, lane, sign }, index) => (
          <span
            // Index as key: hits are positional
            key={index}
            className={cn(
              "absolute -translate-x-1/2 -translate-y-1/2 font-semibold",
              lane === "cymbal"
                ? "text-muted-foreground"
                : lane === "tom"
                  ? "text-foreground/70"
                  : "text-foreground",
              sign === "●" && "size-2 rounded-full bg-current",
            )}
            style={{
              left: left(at),
              top: (LANES.indexOf(lane) + 0.5) * LANE_GAP + 0.5,
            }}
          >
            {sign === "●" ? null : sign}
          </span>
        ))}
        {ink?.pitches.map(({ at, length, pitch, tie }, index) => {
          const [low, high] = score.range;
          const share = (high - pitch) / Math.max(1, high - low);
          return (
            <span
              // Index as key: notes are positional
              key={index}
              className={cn(
                "absolute rounded-full bg-foreground/75",
                tie && "opacity-50",
              )}
              style={{
                left: `calc(${left(at)} - 6px)`,
                width: `calc((100% - ${LEAD}px) * ${length} - 2px)`,
                height: NOTE_HEIGHT - 1,
                top: 3 + share * (ROLL_HEIGHT - NOTE_HEIGHT - 6),
              }}
            />
          );
        })}
        {ink?.strokes.map(({ at, step }) => (
          <StrokeArrow
            key={at}
            stroke={step.stroke ?? "D"}
            accent={step.accent}
            className="absolute top-1/2 h-4 w-2.5 -translate-x-1/2 -translate-y-1/2"
            style={{ left: left(at) }}
          />
        ))}
      </span>
      {sung && (
        <span className="relative block h-5 text-foreground text-xs">
          {ink?.sung.map(({ at, text }) => (
            <span
              key={at}
              className="absolute top-1.5 -translate-x-1/2"
              style={{ left: left(at) }}
            >
              {text}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

function Fret({ mark }: { mark: FretMark }) {
  const { at, string, fret, tie, lost, to, after } = mark;
  const top = (string - 0.5) * STRING_GAP + 0.5;
  return (
    <>
      <span
        className={cn(
          "absolute -translate-x-1/2 -translate-y-1/2 bg-background px-px font-medium tabular-nums",
          tie ? "text-muted-foreground" : "text-foreground",
          lost && "text-destructive",
        )}
        style={{ left: left(at), top }}
      >
        {lost ? "?" : tie ? `(${fret})` : fret === "x" ? "×" : fret}
        {after && (
          <span className="absolute left-full text-[9px] text-chord">
            {after}
          </span>
        )}
      </span>
      {to && (
        <span
          className="absolute -translate-x-1/2 -translate-y-1/2 text-[9px] text-chord"
          style={{ left: left((at + to.at) / 2), top: top - 1 }}
        >
          {to.sign}
        </span>
      )}
    </>
  );
}

/** An arrow of the strumming hand: up or down, hollow when muted, a cross for a slap. */
export function StrokeArrow({
  stroke,
  accent = false,
  className,
  style,
}: {
  stroke: Stroke;
  accent?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const muted = stroke === "d" || stroke === "u";
  const up = stroke === "U" || stroke === "u";
  return (
    <svg
      viewBox="0 0 10 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={accent ? 2.4 : 1.5}
      strokeDasharray={muted ? "1.5 2.6" : undefined}
      className={cn(
        accent ? "text-foreground" : "text-muted-foreground",
        className,
      )}
      style={style}
    >
      {stroke === "x" ? (
        <path d="M2 5l6 6M8 5l-6 6" strokeDasharray="none" />
      ) : (
        <path
          d="M5 1.5v13M1.5 11L5 14.5 8.5 11"
          transform={up ? "rotate(180 5 8)" : undefined}
        />
      )}
    </svg>
  );
}
