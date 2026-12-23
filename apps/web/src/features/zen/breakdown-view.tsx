"use client";

import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { memo, useLayoutEffect, useMemo, useRef } from "react";

import { tabLabel } from "@/features/tab/tab-staff";
import { cn } from "@/lib/utils";

import {
  attacks,
  type Cell,
  type Measure,
  type ScorePosition,
} from "./breakdown";
import { Cue, cueText, fretName } from "./cue";

const STRINGS = [1, 2, 3, 4, 5, 6];
/** The narrowest column that still fits a two-digit fret in its circle. */
const MIN_COLUMN = 31;
const STAFF_TOP = 26;
const STRING_GAP = 22;
const STAFF_HEIGHT = 186;

const stringY = (string: number) => STAFF_TOP + (string - 1) * STRING_GAP;

/** Playing techniques of a beat, in the tab staff's own signs. */
function techniques({ tab, notes }: Cell): string {
  const marks = notes.flatMap(({ effects }) => [
    effects.hammer && "h/p",
    effects.slide && "sl.",
    effects.vibrato && "~",
    effects.bend && `↗${Math.max(...effects.bend) / 4}`,
  ]);
  return [
    ...new Set(
      [tab?.palmMute && "P.M.", tab?.letRing && "let ring", ...marks].filter(
        Boolean,
      ),
    ),
  ].join(" ");
}

/**
 * Columns in proportion to their duration. The number sits where the note starts: half the
 * bar's shortest step in, under the same count label however long it lasts.
 */
export function layoutBar(bar: Measure) {
  const length = bar.end - bar.start;
  const widths = bar.cells.map(
    (cell, i) => (bar.cells[i + 1]?.start ?? bar.end) - cell.start,
  );
  const unit = Math.min(
    ...widths,
    ...bar.grid.map(
      (tick, i) => (bar.grid[i + 1]?.start ?? bar.end) - tick.start,
    ),
  );
  const percent = (seconds: number) => `${(seconds / length) * 100}%`;
  return {
    minWidth: Math.ceil((MIN_COLUMN * length) / unit - 1e-6),
    columns: bar.cells.map((cell, i) => ({
      cell,
      width: percent(widths[i]),
      center: `${(unit * 50) / widths[i]}%`,
    })),
    labels: bar.grid.map((tick) => ({
      label: tick.label,
      left: percent(tick.start - bar.start + unit / 2),
    })),
  };
}

/** The bar being played: six strings with frets and the count, what to play now and next. */
export const BreakdownView = memo(function BreakdownView({
  position,
  title,
  barLabel,
  pattern,
  warning,
  paused,
  partName,
  onSeek,
}: {
  position: ScorePosition;
  title: string;
  barLabel: string;
  /** «Перебор · 69 BPM». */
  pattern: string;
  warning: string | null;
  paused: boolean;
  partName: (section: number) => string;
  onSeek: (time: number) => void;
}) {
  const t = useTranslations("zen");
  const { bar, current, count, next, change, previousStep, nextStep } =
    position;
  const scroller = useRef<HTMLDivElement>(null);
  const shownBar = useRef(bar);
  const { columns, labels, minWidth } = useMemo(() => layoutBar(bar), [bar]);

  // A dense bar is wider than the screen: keep the current column in view with room ahead.
  useLayoutEffect(() => {
    const element = scroller.current;
    const active = element?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!element || !active) {
      return;
    }
    // A new bar is in place at once; only moves inside a bar are smooth.
    if (shownBar.current !== bar) {
      shownBar.current = bar;
      element.scrollTo({ left: 0, behavior: "instant" });
    }
    const follow = () => {
      const x = active.offsetLeft;
      const { clientWidth, scrollLeft } = element;
      if (x < scrollLeft || x + MIN_COLUMN * 2.5 > scrollLeft + clientWidth) {
        element.scrollLeft = Math.max(0, x - clientWidth * 0.3);
      }
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(element);
    return () => observer.disconnect();
  }, [bar, current, paused]);

  const elsewhere = (cell?: Cell) =>
    cell && cell.source.section !== bar.part.section
      ? partName(cell.source.section)
      : null;
  const marks = [current.tab?.text, techniques(current), current.tab?.syllable]
    .filter(Boolean)
    .join(" · ");
  const after = [elsewhere(change), change?.chord].filter(Boolean).join(" · ");
  const inBar =
    change && change.start < bar.end && change.start > current.start;

  const step = (
    label: string,
    target: Cell | undefined,
    icon: React.ReactNode,
  ) =>
    paused && (
      <button
        type="button"
        aria-label={label}
        disabled={!target}
        onClick={() => target && onSeek(target.start)}
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/5 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-chord disabled:opacity-30 [&_svg]:size-5"
      >
        {icon}
      </button>
    );

  return (
    <div className="low:grid low:grid-cols-[1.35fr_1fr] low:gap-x-5">
      <div className="mb-3 flex items-baseline gap-2.5 tabular-nums @max-[500px]:mb-2 low:col-span-2 low:mb-1.5">
        <b className="min-w-0 truncate font-semibold text-xl tracking-[-0.03em] @max-[500px]:text-[17px]">
          {title}
        </b>
        <span className="shrink-0 text-[#b4c3be] text-[13px] @max-[500px]:text-xs">
          {barLabel}
        </span>
        <span className="ml-auto min-w-0 truncate text-[#bfccc6] text-[13px] @max-[500px]:text-xs">
          {pattern}
        </span>
      </div>

      {warning && (
        <p className="mb-2 rounded-md bg-destructive/10 px-2 py-1 text-destructive text-xs low:col-span-2">
          {warning}
        </p>
      )}

      <div className="flex h-fit overflow-hidden rounded-[16px] border border-[#33413c] bg-[#18201f] pr-1.5">
        <div aria-hidden className="relative w-6 shrink-0 @min-[501px]:w-8">
          {STRINGS.map((string) => (
            <span
              key={string}
              className="absolute right-2 -translate-y-1/2 font-mono text-[#a6b6af] text-[11px]"
              style={{ top: stringY(string) }}
            >
              {string}
            </span>
          ))}
        </div>
        <div
          ref={scroller}
          className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] motion-safe:scroll-smooth"
        >
          <div
            className="relative isolate flex"
            style={{ minWidth, height: STAFF_HEIGHT }}
          >
            {STRINGS.map((string) => (
              <i
                key={string}
                className="pointer-events-none absolute inset-x-0 -z-10 h-px bg-[#65736e]"
                style={{ top: stringY(string) }}
              />
            ))}
            {columns.map(({ cell, width, center }, i) => {
              const active = cell === current;
              const label = [
                `${i + 1}`,
                ...(cell.detail
                  ? cell.notes.length > 0
                    ? cell.notes.map((note) =>
                        [
                          t("string", { string: note.string }),
                          fretName(t, note),
                          note.tie && t("hold"),
                        ]
                          .filter(Boolean)
                          .join(" "),
                      )
                    : [cueText(t, cell).title]
                  : [cell.chord]),
                techniques(cell),
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <button
                  // Index as key: columns are positional
                  key={i}
                  type="button"
                  aria-label={label}
                  aria-current={active ? "step" : undefined}
                  onClick={() => onSeek(cell.start)}
                  style={{ width }}
                  className={cn(
                    "group relative h-full shrink-0 outline-none",
                    "before:absolute before:inset-x-[4%] before:top-2.5 before:bottom-[7px] before:-z-10 before:rounded-[9px] focus-visible:before:ring-2 focus-visible:before:ring-chord",
                    active
                      ? "before:bg-chord/15 before:ring-1 before:ring-chord/30"
                      : "hover:before:bg-white/5",
                  )}
                >
                  {active && (
                    <i
                      className="absolute top-[3px] h-1.5 w-[9px] -translate-x-1/2 bg-chord [clip-path:polygon(0_0,100%_0,50%_100%)]"
                      style={{ left: center }}
                    />
                  )}
                  {cell.notes.map((note) => (
                    <b
                      key={note.string}
                      style={{ left: center, top: stringY(note.string) }}
                      className={cn(
                        "absolute flex h-[23px] min-w-[23px] -translate-1/2 items-center justify-center rounded-full bg-[#18201f] font-semibold text-base tabular-nums leading-none @min-[501px]:h-[26px] @min-[501px]:min-w-[26px] @min-[501px]:text-[17px]",
                        cell.start < current.start && "text-[#96a49f]",
                        note.tie && "font-normal text-[#96a49f]",
                        note.unreachable && "text-destructive",
                        active &&
                          !note.tie &&
                          !note.unreachable &&
                          "h-[26px] min-w-[26px] bg-chord font-bold text-[#18201f] @min-[501px]:h-[30px] @min-[501px]:min-w-[30px]",
                        cell === next &&
                          next.start > current.start &&
                          attacks(next).includes(note) &&
                          "outline-[1.5px] outline-[#dce5df]",
                      )}
                    >
                      {note.fret === "x" ? "×" : tabLabel(note)}
                    </b>
                  ))}
                </button>
              );
            })}
            {labels.map(({ left, label }, i) => (
              <span
                // Index as key: count labels are positional
                key={i}
                aria-hidden
                className={cn(
                  "pointer-events-none absolute bottom-3.5 -translate-x-1/2 text-[#c4cfca] text-sm tabular-nums",
                  (label === "&" || label === "a") && "text-[#a2b1ab]",
                  count === i && "font-bold text-chord",
                )}
                style={{ left }}
              >
                {label === "&" ? t("and") : label === "a" ? t("andA") : label}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div>
        <div className="mt-4 grid grid-cols-2 gap-5 @max-[500px]:mt-3.5 @max-[500px]:gap-2 short:mt-2 low:mt-0 low:grid-cols-1 low:gap-2">
          <Cue cell={current} />
          <Cue cell={next} next section={elsewhere(next)} />
        </div>
        <div className="mt-4 flex min-h-11 items-center gap-2 border-white/7 border-t pt-2 text-[#c3d1cb] text-[13px] @max-[500px]:mt-3 @max-[500px]:text-xs short:mt-1.5 short:pt-1">
          {step(t("prevStep"), previousStep, <ChevronLeft />)}
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
            {marks && <span>{marks}</span>}
            {current.chord && (
              <span>
                {t("chord")}{" "}
                <strong className="text-foreground">{current.chord}</strong>
              </span>
            )}
            {after && (
              <>
                <ArrowRight aria-hidden className="size-3.5" />
                <span>
                  {inBar ? t("next") : t("nextBar")}{" "}
                  <strong className="text-foreground">{after}</strong>
                </span>
              </>
            )}
          </div>
          {step(t("nextStep"), nextStep, <ChevronRight />)}
        </div>
      </div>
    </div>
  );
});
