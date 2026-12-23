"use client";

import { useTranslations } from "next-intl";
import { memo, useMemo } from "react";

import { tabLabel } from "@/features/tab/tab-staff";
import { cn } from "@/lib/utils";

import {
  attacks,
  type Cell,
  type Measure,
  type PositionNote,
  type Score,
  type ScorePosition,
} from "./breakdown";
import {
  chordsOf,
  layoutRows,
  layoutSlot,
  slotWords,
  type StaffRow,
  upcomingRows,
  WIDE,
} from "./breakdown-rows";
import { useSize } from "./use-size";

const STRINGS = [1, 2, 3, 4, 5, 6];
/**
 * A staff and its lanes, in pixels: chords and the pointer above it, the count and the words
 * below. `gap` is the least between two strings, so notes on neighbouring ones stay apart.
 */
type Lanes = { top: number; count: number; words: number; gap: number };
const PHONE_LANES: Lanes = { top: 30, count: 26, words: 22, gap: 17 };
const WIDE_LANES: Lanes = { top: 32, count: 28, words: 28, gap: 18 };
/** Where the usual rows leave no room for a second one: seeing ahead matters more than size. */
const TIGHT_LANES: Lanes = { top: 24, count: 24, words: 20, gap: 12 };
const MAX_GAP = 40;
const ROW_GAP = 8;
/** String numbers on the left, the border and the padding on the right. */
const GUTTER = 32;
/** A chord of the preview with its words. */
const PHONE_CHORD = { width: 150, height: 64 };
const WIDE_CHORD = { width: 300, height: 92 };
/** The preview's name and padding. */
const HANDOFF_HEAD = 40;
/** Before the page is measured: a phone. */
const PHONE = { width: 358, height: 560 };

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

/** How many rows fill the page, and how far their strings stretch to use all of it. */
export function pageRows(width: number, height: number, sung: boolean) {
  const fit = (lanes: Lanes) => {
    const above = lanes.top + lanes.count + (sung ? lanes.words : 0);
    const least = above + 5 * lanes.gap;
    const size = Math.floor((height + ROW_GAP) / (least + ROW_GAP));
    const rowHeight = (height + ROW_GAP) / Math.max(1, size) - ROW_GAP;
    const gap = Math.floor((rowHeight - above) / 5);
    return {
      size: Math.max(1, size),
      top: lanes.top,
      count: lanes.count,
      words: sung ? lanes.words : 0,
      gap: Math.min(MAX_GAP, Math.max(lanes.gap, gap)),
    };
  };
  const usual = fit(width < WIDE ? PHONE_LANES : WIDE_LANES);
  if (usual.size > 1) {
    return usual;
  }
  const tight = fit(TIGHT_LANES);
  return tight.size > 1 ? { ...tight, size: 2 } : usual;
}

type T = ReturnType<typeof useTranslations<"zen">>;

/** The fret as a musician says it: «Открытая», «2-й лад», «Глушение». */
function fretName(t: T, note: PositionNote) {
  if (note.unreachable) {
    return t("unavailable");
  }
  if (note.fret === "x") {
    return t("dead");
  }
  return note.fret === 0 ? t("open") : t("fret", { fret: note.fret });
}

/** A column in words: «3, 2-я струна 1-й лад», «4, Пауза». */
function columnName(t: T, cell: Cell, index: number) {
  const notes = cell.notes.map((note) =>
    [t("string", { string: note.string }), fretName(t, note)]
      .concat(note.tie ? t("hold") : [])
      .join(" "),
  );
  if (notes.length === 0) {
    notes.push(cell.detail || !cell.chord ? t("rest") : cell.chord);
  }
  return [index + 1, ...notes, techniques(cell)].filter(Boolean).join(", ");
}

/** One row of the page. Only the row being played gets `current`, so the others stay still. */
const Staff = memo(function Staff({
  row,
  gap,
  top,
  countLane,
  wordsLane,
  name,
  current,
  count,
  next,
  onSeek,
}: {
  row: StaffRow;
  /** Pixels between strings. */
  gap: number;
  /** Heights of the lanes around the strings, the same on every row; no words, no lane. */
  top: number;
  countLane: number;
  wordsLane: number;
  /** Set where another section starts. */
  name: string | null;
  current?: Cell;
  count?: number;
  /** The next attack, when it is on this row. */
  next?: Cell;
  onSeek: (time: number) => void;
}) {
  const t = useTranslations("zen");
  const stringY = (string: number) => top + (string - 1) * gap;
  const height = top + 5 * gap + countLane + wordsLane;
  const size = Math.min(gap + 3, 34);
  const slots = useMemo(
    () =>
      row.slots.map((slot) => ({
        ...slot,
        ...layoutSlot(slot),
        words: slotWords(slot),
      })),
    [row],
  );

  return (
    <div
      className={cn(
        "relative flex shrink-0 overflow-hidden rounded-2xl border border-border bg-(--row) pr-1.5",
        count !== undefined
          ? "border-foreground/20 [--row:var(--surface)]"
          : "[--row:color-mix(in_oklab,var(--surface)_45%,var(--background))]",
      )}
      style={{ height }}
    >
      {name && (
        <span className="absolute top-1.5 right-3 z-10 max-w-1/2 truncate rounded bg-(--row) pl-2 font-semibold text-muted-foreground text-xs">
          {name}
        </span>
      )}
      <div aria-hidden className="relative w-6 shrink-0">
        {STRINGS.map((string) => (
          <span
            key={string}
            className="absolute right-2 -translate-y-1/2 font-mono text-muted-foreground text-[11px]"
            style={{ top: stringY(string) }}
          >
            {string}
          </span>
        ))}
      </div>
      <div className="relative isolate flex min-w-0 flex-1">
        {STRINGS.map((string) => (
          <i
            key={string}
            className="pointer-events-none absolute inset-x-0 -z-20 h-px bg-foreground/35"
            style={{ top: stringY(string) }}
          />
        ))}
        {slots.map(({ bar, from, to, share, columns, labels, words }) => (
          <div
            key={from}
            className="relative h-full shrink-0"
            style={{ width: `${share * 100}%` }}
          >
            {to > bar.end - 1e-6 && (
              <i
                className="pointer-events-none absolute right-0 -z-20 w-px bg-foreground/35"
                style={{ top, height: 5 * gap }}
              />
            )}
            {columns.map(({ cell, index, left, width, center }) => {
              const active = cell === current;
              const above = cell.words !== undefined ? cell.chord : null;
              const marks = [cell.tab?.text, techniques(cell)]
                .filter(Boolean)
                .join(" ");
              return (
                <button
                  key={cell.start}
                  type="button"
                  aria-label={columnName(t, cell, index)}
                  aria-current={active ? "step" : undefined}
                  onClick={() => onSeek(cell.start)}
                  style={{ left, width }}
                  className={cn(
                    "absolute inset-y-0 outline-none",
                    "before:absolute before:inset-x-[4%] before:top-[22px] before:-z-10 before:rounded-[9px] focus-visible:before:ring-2 focus-visible:before:ring-chord",
                    words.length > 0 || cell.tab?.syllable
                      ? "before:bottom-6"
                      : "before:bottom-1",
                    active
                      ? "before:bg-chord/15 before:ring-1 before:ring-chord/30"
                      : "hover:before:bg-foreground/5",
                  )}
                >
                  {(above || marks) && (
                    <span
                      className={cn(
                        "absolute top-1 whitespace-nowrap",
                        above
                          ? "font-semibold text-base text-chord leading-5"
                          : "-translate-x-1/2 text-muted-foreground text-[11px] leading-5",
                      )}
                      style={{ left: above ? 6 : center }}
                    >
                      {above ?? marks}
                    </span>
                  )}
                  {cell.notes.map((note) => (
                    <b
                      key={note.string}
                      style={{
                        left: center,
                        top: stringY(note.string),
                        height: active ? size + 3 : size,
                        minWidth: active ? size + 3 : size,
                        fontSize: Math.min(22, Math.max(15, size * 0.75)),
                      }}
                      className={cn(
                        "absolute flex -translate-1/2 items-center justify-center rounded-full bg-(--row) font-semibold tabular-nums leading-none",
                        current &&
                          cell.start < current.start &&
                          "text-muted-foreground",
                        note.tie && "font-normal text-muted-foreground",
                        note.unreachable && "text-destructive",
                        active &&
                          !note.tie &&
                          !note.unreachable &&
                          "z-10 bg-primary font-bold text-primary-foreground",
                        cell === next &&
                          attacks(next).includes(note) &&
                          "outline-[1.5px] outline-foreground/85",
                      )}
                    >
                      {note.fret === "x" ? "×" : tabLabel(note)}
                    </b>
                  ))}
                  {cell.tab?.syllable && (
                    <span
                      className="absolute bottom-1 -translate-x-1/2 whitespace-nowrap text-foreground/90 text-sm leading-4 wide:text-base wide:leading-5"
                      style={{ left: center }}
                    >
                      {cell.tab.syllable}
                    </span>
                  )}
                </button>
              );
            })}
            {labels.map(({ index, left, label }) => (
              <span
                key={index}
                aria-hidden
                className={cn(
                  "pointer-events-none absolute -translate-x-1/2 text-foreground/80 text-sm leading-4 tabular-nums",
                  (label === "&" || label === "a") && "text-muted-foreground",
                  bar.cells.includes(current!) &&
                    count === index &&
                    "font-bold text-chord",
                )}
                style={{ left, top: top + 5 * gap + countLane / 2 - 4 }}
              >
                {label === "&" ? t("and") : label === "a" ? t("andA") : label}
              </span>
            ))}
            {words.map(({ left, width, text }) => (
              <span
                key={left}
                className="pointer-events-none absolute bottom-1 truncate pl-1.5 text-foreground/90 text-sm leading-4 wide:text-base wide:leading-5"
                style={{ left, width }}
              >
                {text}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
});

/** Where the notes give way to strumming: the chords to come, or the end of the song. */
const Handoff = memo(function Handoff({
  bars,
  name,
  width,
  height,
  onSeek,
}: {
  bars: Measure[];
  name: string;
  width: number;
  height: number;
  onSeek: (time: number) => void;
}) {
  const t = useTranslations("zen");
  const size = width < WIDE ? PHONE_CHORD : WIDE_CHORD;
  const columns = Math.max(1, Math.floor((width - 24) / size.width));
  const lines = Math.max(1, Math.floor((height - HANDOFF_HEAD) / size.height));
  const chords = chordsOf(bars).slice(0, columns * lines);
  return (
    <section className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-foreground/15 border-dashed px-3 py-2.5">
      <p className="text-muted-foreground text-xs">
        {bars.length > 0 && `${t("next")} · `}
        <b className="font-semibold text-foreground">
          {bars.length > 0 ? name : t("final")}
        </b>
      </p>
      <div
        className="mt-1 grid"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {chords.map((cell) => (
          <button
            key={cell.start}
            type="button"
            onClick={() => onSeek(cell.start)}
            style={{ height: size.height }}
            className="flex min-w-0 flex-col justify-center rounded-lg pr-2 text-left outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-chord"
          >
            <b className="font-semibold text-chord text-xl leading-6 wide:text-3xl wide:leading-9">
              {cell.chord}
            </b>
            <span className="w-full truncate text-foreground/80 text-sm wide:text-base">
              {cell.words}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
});

/**
 * The notes as a page of tablature: the row being played is always the top one, and the rest of
 * the screen is what comes next.
 */
export const BreakdownView = memo(function BreakdownView({
  score,
  position,
  repeat,
  title,
  barLabel,
  pattern,
  warning,
  partName,
  onSeek,
}: {
  score: Score;
  position: ScorePosition;
  /** The part goes round: what comes next is its beginning. */
  repeat: boolean;
  title: string;
  barLabel: string;
  /** «Перебор · 69 BPM». */
  pattern: string;
  warning: string | null;
  partName: (section: number) => string;
  onSeek: (time: number) => void;
}) {
  const [page, { width, height }] = useSize<HTMLDivElement>(PHONE);
  const { current, count, next } = position;
  const layout = useMemo(
    () => layoutRows(score, width - GUTTER),
    [score, width],
  );
  const sung = useMemo(
    () => score.cells.some((c) => c.detail && (c.words || c.tab?.syllable)),
    [score],
  );
  const {
    size,
    top,
    count: countLane,
    words: wordsLane,
    gap,
  } = pageRows(width, height, sung);
  const { rows, handoff } = upcomingRows(score, layout, position, size, repeat);
  const left =
    height - rows.length * (top + 5 * gap + countLane + wordsLane + ROW_GAP);

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex shrink-0 items-baseline gap-2.5 tabular-nums @max-[500px]:mb-2 low:mb-1.5">
        <b className="min-w-0 truncate font-semibold text-xl tracking-[-0.03em] @max-[500px]:text-[17px]">
          {title}
        </b>
        <span className="shrink-0 text-muted-foreground text-[13px] @max-[500px]:text-xs">
          {barLabel}
        </span>
        <span className="ml-auto min-w-0 truncate text-muted-foreground text-[13px] @max-[500px]:text-xs">
          {pattern}
        </span>
      </div>

      {warning && (
        <p className="mb-2 shrink-0 rounded-xl bg-destructive/10 px-3 py-1 text-destructive text-xs">
          {warning}
        </p>
      )}

      <div
        ref={page}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden [scrollbar-width:none]"
        style={{ gap: ROW_GAP }}
      >
        {rows.map((row, i) => {
          const playing = i === 0;
          const before = rows[i - 1];
          return (
            <Staff
              // A repeated part can be on the page twice
              key={`${row.start}:${rows.indexOf(row) === i ? 0 : i}`}
              row={row}
              gap={gap}
              top={top}
              countLane={countLane}
              wordsLane={wordsLane}
              name={
                before && before.part !== row.part
                  ? partName(row.part.section)
                  : null
              }
              current={playing ? current : undefined}
              count={playing ? count : undefined}
              next={
                next &&
                i < 2 &&
                (i > 0 || next.start > current.start) &&
                row.slots.some(({ bar }) => bar.cells.includes(next))
                  ? next
                  : undefined
              }
              onSeek={onSeek}
            />
          );
        })}
        {handoff && left > PHONE_CHORD.height + HANDOFF_HEAD && (
          <Handoff
            bars={handoff}
            name={handoff[0] ? partName(handoff[0].part.section) : ""}
            width={width}
            height={left}
            onSeek={onSeek}
          />
        )}
      </div>
    </div>
  );
});
