"use client";

import {
  type Rhythm,
  type SongDoc,
  strumSymbols,
} from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";
import { memo, useMemo } from "react";

import { LineView } from "@/features/song/line-view";
import { cn } from "@/lib/utils";

import { type Cell, type ScorePosition, stepLabels } from "./breakdown";
import { Cue } from "./cue";
import { nearbyLines } from "./zen-view";

const LINES = 3;

/** A pattern with its count, the sounding step filled. */
const RhythmBox = memo(function RhythmBox({
  rhythm,
  active,
  tempo,
}: {
  rhythm: Rhythm;
  active: number;
  tempo: string;
}) {
  const t = useTranslations("zen");
  const { symbols, counts, columns } = useMemo(() => {
    const symbols = strumSymbols(rhythm);
    return {
      symbols,
      counts: stepLabels(rhythm),
      columns: symbols.length > 12 ? 8 : symbols.length,
    };
  }, [rhythm]);
  return (
    <div className="flex items-center gap-4 rounded-[14px] border border-border bg-white/2 px-4 py-3 @max-[500px]:block @max-[500px]:px-2.5 @max-[500px]:py-2 low:py-1.5">
      <div className="min-w-[100px] font-semibold text-sm @max-[500px]:mb-1.5 @max-[500px]:flex @max-[500px]:justify-between @max-[500px]:px-1 @max-[500px]:text-xs">
        {rhythm.name}
        <small className="mt-0.5 block font-normal text-muted-foreground text-xs @max-[500px]:mt-0">
          {tempo}
        </small>
      </div>
      <div
        className="grid flex-1 gap-1 @max-[500px]:gap-0.5"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {symbols.map((symbol, step) => {
          const count = counts[step];
          return (
            <span
              // Index as key: steps are positional
              key={step}
              data-active={step === active || undefined}
              className={cn(
                "flex h-[50px] flex-col items-center justify-center gap-1 rounded-lg font-semibold text-[#d4dcd7] text-xl leading-none @max-[500px]:h-11 @max-[500px]:text-lg low:h-10",
                rhythm.steps[step]?.accent && "text-foreground",
                step === active && "bg-chord text-background",
              )}
            >
              <small
                className={cn(
                  "h-3 font-normal text-[#a6afaa] text-[11px] tabular-nums",
                  step === active && "text-background",
                )}
              >
                {count === "&" ? t("and") : count === "a" ? t("andA") : count}
              </small>
              {symbol}
            </span>
          );
        })}
      </div>
    </div>
  );
});

/** Playing the accompaniment: the sounding chord and the next one, the pattern, three lines. */
export const ChordsView = memo(function ChordsView({
  doc,
  position,
  repeat,
  tempo,
  partName,
  onSeekLine,
}: {
  doc: SongDoc;
  position: ScorePosition;
  repeat: boolean;
  tempo: string;
  partName: (section: number) => string;
  onSeekLine: (section: number, line: number, item: number | null) => void;
}) {
  const { current, change, bar } = position;
  const { source } = current;
  const elsewhere = (cell?: Cell) =>
    cell && cell.source.section !== bar.part.section
      ? partName(cell.source.section)
      : null;
  const lines = useMemo(
    () => nearbyLines(doc, source.section, source.line, LINES, repeat),
    [doc, source.section, source.line, repeat],
  );
  const item = source.kind === "chord" ? source.item : null;

  return (
    <div>
      <div className="mb-4 grid min-h-[72px] grid-cols-2 gap-2 @min-[501px]:gap-6 short:mb-2 low:grid-cols-2">
        <Cue cell={current} harmony />
        <Cue cell={change} next harmony section={elsewhere(change)} />
      </div>
      {current.rhythm && (
        <RhythmBox
          rhythm={current.rhythm}
          active={current.step}
          tempo={tempo}
        />
      )}
      <div className="flex min-h-[150px] flex-col justify-center gap-3 py-4 low:min-h-0 low:py-2">
        {lines.map((entry, index) => (
          <div
            key={`${entry.section}:${entry.line}:${index}`}
            className={cn(
              "flex items-end gap-3 border-transparent border-l-[3px] pl-3 text-[clamp(1rem,4.6cqw,1.5rem)] tracking-[-0.02em]",
              index === 0
                ? "border-chord font-semibold"
                : index === 1
                  ? "text-[#c4cdc8]"
                  : "text-[#a3aea9]",
            )}
          >
            <LineView
              items={entry.items}
              activeItem={index === 0 ? item : null}
              onChord={(_chord, _anchor, tapped) =>
                onSeekLine(entry.section, entry.line, tapped)
              }
              className="min-w-0"
            />
            {entry.section !== source.section && (
              <span className="ml-auto shrink-0 text-muted-foreground text-xs">
                {partName(entry.section)}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
});
