"use client";

import { barreOf } from "@chordtune/audio";
import {
  type ChordEvent,
  chordKey,
  noteName,
  type Shape,
  type TimelineEvent,
} from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { ChordDiagram } from "@/features/chords/chord-diagram";
import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";
import type { Ink, Score } from "./ink";
import { SectionName } from "./section-name";
import type { Row, Sheet } from "./sheet";
import { spotFinder } from "./sheet";
import { Staff, StrokeArrow } from "./staff";

const MARKERS = new Set([3, 5, 7, 9, 12, 15, 17, 19]);
const MIN_FRETS = 5;

/** A whole number that follows the song; the component renders only when it changes. */
function useStep(player: SongPlayer, step: (bar: number) => number): number {
  const [value, setValue] = useState(() => step(player.position()));
  useEffect(() => player.onFrame((bar) => setValue(step(bar))), [player, step]);
  return value;
}

type Dot = {
  string: number;
  fret: number;
  /** Sounding now, coming in this bar, or the next chord showing through. */
  tone: "now" | "bar" | "next";
};

/** The song from across the room: where the fingers are, what comes next, one line of words. */
export function NeckView({
  player,
  sheet,
  events,
  score,
  strum,
  strings,
  shapeOf,
}: {
  player: SongPlayer;
  sheet: Sheet;
  events: readonly TimelineEvent[];
  /** The chosen part; `null` for the chords. */
  score: Score | null;
  /** The rhythm of the chords, drawn under the neck. */
  strum: Score | null;
  /** Open strings of what is on the neck, thickest first. */
  strings: readonly number[];
  shapeOf: (chord: string) => Shape | null;
}) {
  const t = useTranslations("player");
  const changes = useMemo(() => chordChanges(events), [events]);
  const find = useMemo(() => spotFinder(sheet), [sheet]);
  const rows = useMemo(() => wordRows(sheet), [sheet]);

  const steps = useMemo(
    () => ({
      change: (bar: number) =>
        changes.findLastIndex(({ start }) => start <= bar + 1e-6),
      cell: (bar: number) => find(bar)?.cell ?? -1,
      bar: (bar: number) =>
        Math.min(
          Math.max(0, Math.ceil(sheet.bars) - 1),
          Math.floor(bar + 1e-6),
        ),
      /** The last beat or so before another chord: time to look at it. */
      soon: (bar: number) => {
        const next = changes.find(({ start }) => start > bar + 1e-6);
        return next && next.start - bar < 0.3 ? 1 : 0;
      },
    }),
    [changes, find, sheet],
  );
  const change = useStep(player, steps.change);
  const cell = useStep(player, steps.cell);
  const bar = useStep(player, steps.bar);
  const soon = useStep(player, steps.soon) === 1;

  const fretted = score?.kind === "frets";
  const ink = score?.bar(bar) ?? null;
  const beat = useBeat(player, ink ?? strum?.bar(bar) ?? null, bar);

  const now = changes[Math.max(0, change)] ?? null;
  const next = changes[Math.max(0, change) + 1] ?? null;
  const shape = now ? shapeOf(now.chord) : null;
  const nextShape = next ? shapeOf(next.chord) : null;

  const dots: Dot[] = fretted
    ? tabDots(ink, beat)
    : [
        ...shapeDots(shape, "now"),
        ...(soon ? shapeDots(nextShape, "next") : []),
      ];
  const range = useMemo(
    () =>
      fretted && score
        ? partRange(score, sheet, bar)
        : shapeRange([shape, soon ? nextShape : null]),
    [fretted, score, sheet, bar, shape, nextShape, soon],
  );

  const row = rows.findIndex(({ cells }) => cells.includes(cell));
  const section = sheet.blocks.findLast(
    ({ span }) => span && span.start <= bar + 1e-6,
  );

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-13rem)] w-full max-w-5xl flex-col justify-evenly gap-3 py-2 md:min-h-[calc(100dvh-15rem)] low:min-h-0 low:grid low:grid-cols-[9rem_1fr] low:items-center low:gap-x-6">
      <div className="flex items-end justify-between gap-4 low:flex-col low:items-start">
        <div className="min-w-0">
          <p className="truncate text-muted-foreground text-sm md:text-base">
            {section && <SectionName player={player} block={section} />}
          </p>
          <p className="truncate font-semibold text-[clamp(3.5rem,min(20vw,13dvh),7.5rem)] text-chord leading-none tracking-[-0.05em]">
            {now && chordKey(now.chord) ? (
              now.chord
            ) : (
              <span className="text-muted-foreground/40">
                {now?.chord ?? "\u00a0"}
              </span>
            )}
          </p>
        </div>
        {next && (
          <div className="flex shrink-0 items-end gap-3 pb-2 text-muted-foreground">
            <p className="text-right low:text-left">
              <span className="block text-sm">{t("next")}</span>
              <span className="block font-semibold text-3xl text-foreground tracking-[-0.04em] md:text-5xl">
                {next.chord}
              </span>
            </p>
            {!score && nextShape && (
              <ChordDiagram
                frets={nextShape}
                size="sm"
                className="max-md:hidden"
              />
            )}
          </div>
        )}
      </div>

      <Neck
        strings={strings}
        dots={dots}
        muted={!fretted && shape ? shape : null}
        from={range.from}
        to={range.to}
      />

      {score ? (
        <div className="text-base low:hidden [--staff-line:color-mix(in_oklab,var(--muted-foreground)_45%,transparent)]">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <StageBar score={score} ink={ink} beat={beat} />
            <div className="opacity-45 max-md:hidden">
              <StageBar score={score} ink={score.bar(bar + 1)} beat={-1} />
            </div>
          </div>
        </div>
      ) : (
        <Strokes ink={strum?.bar(bar) ?? null} beat={beat} />
      )}

      <div className="min-h-[3.6rem] text-balance text-center low:col-span-2 low:min-h-0 text-xl leading-snug md:text-2xl">
        <p className="font-medium">
          {rows[row]?.words.map(({ id, text }) => (
            <span
              key={id}
              className={cn(
                "transition-colors duration-300",
                id !== cell && "text-foreground/60",
              )}
            >
              {text}
            </span>
          ))}
        </p>
        <p className="mt-1 truncate text-base text-muted-foreground/70 low:hidden">
          {rows[row + 1]?.words.map(({ text }) => text).join("")}
        </p>
      </div>
    </div>
  );
}

/** One change a chord, however many bars it is held. */
function chordChanges(events: readonly TimelineEvent[]): ChordEvent[] {
  const result: ChordEvent[] = [];
  for (const event of events) {
    if (event.kind === "chord" && result.at(-1)?.chord !== event.chord) {
      result.push(event);
    }
  }
  return result;
}

function wordRows(sheet: Sheet) {
  return sheet.blocks
    .flatMap(({ rows }) => rows)
    .filter((row): row is Extract<Row, { kind: "bars" }> => row.kind === "bars")
    .map(({ cells }) => ({
      cells: cells.map(({ id }) => id),
      words: cells.map(({ id, pieces }) => ({
        id,
        text: pieces.map(({ text }) => text).join(""),
      })),
    }));
}

/** Which mark of the bar sounds: its index among the different moments of the bar. */
function useBeat(player: SongPlayer, ink: Ink | null, bar: number): number {
  const moments = useMemo(() => momentsOf(ink), [ink]);
  const step = useMemo(
    () => (at: number) => {
      const inside = at - bar;
      return player.getState().playing || at > 0
        ? moments.findLastIndex((moment) => moment <= inside + 1e-3)
        : -1;
    },
    [moments, bar, player],
  );
  return useStep(player, step);
}

function momentsOf(ink: Ink | null): number[] {
  if (!ink) {
    return [];
  }
  const all = [...ink.frets, ...ink.drums, ...ink.pitches, ...ink.strokes];
  return [...new Set(all.map(({ at }) => at))].sort((a, b) => a - b);
}

function shapeDots(shape: Shape | null, tone: Dot["tone"]): Dot[] {
  return (shape ?? []).flatMap((fret, index) =>
    fret === null ? [] : [{ string: (shape?.length ?? 0) - index, fret, tone }],
  );
}

function tabDots(ink: Ink | null, beat: number): Dot[] {
  if (!ink) {
    return [];
  }
  const at = momentsOf(ink)[beat];
  const dots = new Map<string, Dot>();
  for (const mark of ink.frets) {
    if (typeof mark.fret !== "number" || mark.lost) {
      continue;
    }
    const key = `${mark.string}:${mark.fret}`;
    const tone = mark.at === at ? "now" : "bar";
    if (tone === "now" || !dots.has(key)) {
      dots.set(key, { string: mark.string, fret: mark.fret, tone });
    }
  }
  return [...dots.values()];
}

/** The frets on screen: from the nut while the hand is near it. */
function frame(frets: number[]): { from: number; to: number } {
  const pressed = frets.filter((fret) => fret > 0);
  const low = Math.min(...pressed, MIN_FRETS);
  const high = Math.max(...pressed, 0);
  if (high <= MIN_FRETS) {
    return { from: 1, to: MIN_FRETS };
  }
  const from = low <= 2 ? 1 : low;
  return { from, to: Math.max(high, from + MIN_FRETS - 1) };
}

const shapeRange = (shapes: (Shape | null)[]) =>
  frame(shapes.flatMap((shape) => (shape ?? []).map((fret) => fret ?? 0)));

/** The same frets for the whole section, so the neck does not jump with every bar. */
function partRange(score: Score, sheet: Sheet, bar: number) {
  const span = sheet.blocks.findLast(
    (block) => block.span && block.span.start <= bar + 1e-6,
  )?.span ?? { start: bar, end: bar + 1 };
  const frets: number[] = [];
  for (let i = Math.floor(span.start); i < span.end; i++) {
    for (const { fret } of score.bar(i)?.frets ?? []) {
      if (typeof fret === "number") {
        frets.push(fret);
      }
    }
  }
  return frame(frets);
}

/** A neck lying the way a tab is written: the thinnest string on top. */
function Neck({
  strings,
  dots,
  muted,
  from,
  to,
}: {
  strings: readonly number[];
  dots: Dot[];
  /** The shape itself, to mark the strings it leaves silent. */
  muted: Shape | null;
  from: number;
  to: number;
}) {
  const count = strings.length;
  const frets = to - from + 1;
  const x = (fret: number) => `${((fret - from + 0.5) / frets) * 100}%`;
  const y = (string: number) => `${((string - 0.5) / count) * 100}%`;
  const barre = muted ? barreOf(muted) : null;
  return (
    <div
      aria-hidden
      className="grid h-(--tall) grid-cols-[2.25rem_1fr] [--tall:clamp(10rem,30dvh,var(--strings)*3.4rem)] low:[--tall:min(50dvh,var(--strings)*3.4rem)]"
      style={
        {
          "--strings": count,
          "--dot": "min(2.25rem, (var(--tall) - 3rem) / var(--strings))",
        } as React.CSSProperties
      }
    >
      <div className="relative mb-6">
        {strings.map((open, index) => {
          const string = count - index;
          const fret = muted?.[index];
          const dot = dots.find((d) => d.string === string && d.fret === 0);
          return (
            <span
              // Index as key: strings are positional
              key={index}
              className={cn(
                "absolute left-1/2 flex size-[min(1.75rem,var(--dot))] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-semibold text-xs transition-colors duration-150",
                dot?.tone === "now"
                  ? muted
                    ? "text-chord ring-2 ring-chord ring-inset"
                    : "bg-primary text-primary-foreground"
                  : dot
                    ? "ring-1 ring-chord/60 ring-inset"
                    : "text-muted-foreground",
              )}
              style={{ top: y(string) }}
            >
              {muted && fret === null ? "×" : noteName(open)}
            </span>
          );
        })}
      </div>
      <div className="relative mb-6">
        <span
          className={cn(
            "absolute inset-y-0 left-0 rounded-full",
            from === 1 ? "w-1.5 bg-foreground" : "w-0.5 bg-foreground/25",
          )}
        />
        {Array.from({ length: frets }, (_, i) => {
          const fret = from + i;
          return (
            <span key={fret}>
              <span
                className="absolute inset-y-0 w-0.5 bg-foreground/20"
                style={{ left: `${((i + 1) / frets) * 100}%` }}
              />
              {MARKERS.has(fret) && (
                <span
                  className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/12"
                  style={{ left: x(fret) }}
                />
              )}
              <span
                className="absolute top-full mt-1 -translate-x-1/2 text-muted-foreground text-xs tabular-nums"
                style={{ left: x(fret) }}
              >
                {MARKERS.has(fret) || fret === from ? fret : ""}
              </span>
            </span>
          );
        })}
        {strings.map((open, index) => (
          <span
            // Index as key: strings are positional
            key={index}
            className="absolute inset-x-0 -translate-y-1/2 bg-neck-string/80"
            style={{
              top: y(count - index),
              height: Math.min(4, Math.max(1.25, 6.5 - open * 0.085)),
            }}
          />
        ))}
        {barre && (
          <span
            className="absolute w-(--dot) -translate-x-1/2 rounded-full bg-primary/45 transition-all duration-200 motion-reduce:transition-none"
            style={{
              left: x(barre.fret),
              top: `calc(${y(count - barre.to)} - var(--dot) / 2)`,
              bottom: `calc(100% - ${y(count - barre.from)} - var(--dot) / 2)`,
            }}
          />
        )}
        {dots
          .filter(({ fret }) => fret >= from && fret <= to)
          .map(({ string, fret, tone }, index) => (
            <span
              key={muted ? `${tone}:${string}` : `${string}:${fret}:${index}`}
              className={cn(
                "absolute flex size-(--dot) -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-bold text-sm transition-[left,background-color] duration-200 ease-out motion-reduce:transition-none",
                tone === "now"
                  ? "z-10 bg-primary text-primary-foreground"
                  : tone === "bar"
                    ? "bg-background text-foreground/80 ring-2 ring-foreground/25 ring-inset"
                    : "border-2 border-chord/70 border-dashed text-transparent",
              )}
              style={{ left: x(fret), top: y(string) }}
            >
              {muted ? noteName((strings[count - string] ?? 0) + fret) : fret}
            </span>
          ))}
      </div>
    </div>
  );
}

/** The strumming hand over one bar; the beat runs along it. */
function Strokes({ ink, beat }: { ink: Ink | null; beat: number }) {
  if (!ink || ink.strokes.length + ink.frets.length === 0) {
    return null;
  }
  if (ink.frets.length > 0) {
    return (
      <div className="text-base [--staff-line:color-mix(in_oklab,var(--muted-foreground)_45%,transparent)]">
        <StageBar
          score={{
            kind: "frets",
            strings: 6,
            range: [60, 60],
            marked: false,
            bar: () => ink,
          }}
          ink={ink}
          beat={beat}
        />
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-1 low:hidden">
      {ink.strokes.map(({ at, step }, index) => (
        <span
          key={at}
          className={cn(
            "flex h-14 max-w-14 flex-1 items-center justify-center rounded-full transition-colors duration-100",
            index === beat && "bg-primary/25",
          )}
        >
          <StrokeArrow
            stroke={step.stroke ?? "D"}
            accent={step.accent}
            className={cn("h-8 w-5", index === beat && "text-chord")}
          />
        </span>
      ))}
    </div>
  );
}

/** One bar of the part, larger than in the text, with the sounding moment lit. */
function StageBar({
  score,
  ink,
  beat,
}: {
  score: Score;
  ink: Ink | null;
  beat: number;
}) {
  const at = momentsOf(ink)[beat];
  return (
    <div className="relative">
      <Staff score={score} ink={ink} />
      {at !== undefined && (
        <span
          aria-hidden
          className="absolute inset-y-0 w-5 -translate-x-1/2 rounded-md bg-primary/25"
          style={{ left: `calc(14px + (100% - 14px) * ${at})` }}
        />
      )}
    </div>
  );
}
