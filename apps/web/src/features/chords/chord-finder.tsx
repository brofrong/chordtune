"use client";

import { strumShape, voicingsFor } from "@chordtune/audio";
import { Eraser, Play } from "lucide-react";
import { useTranslations } from "next-intl";

import { SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import type { StrumPlayerControls } from "@/features/rhythm/use-strum-player";
import { cn } from "@/lib/utils";

import { Fretboard } from "./fretboard";
import { identify } from "./identify";
import { SHAPE_GRID, ShapeCard } from "./shape-card";

const EXAMPLE = "Am";
const OTHER_SHAPES = 8;

/** Long names (`C#7sus4/G#`) step down so they stay on one line beside the play button. */
const nameSize = (name: string) =>
  name.length <= 4
    ? "text-[5rem] lg:text-[6rem]"
    : name.length <= 6
      ? "text-[3.5rem] lg:text-[5rem]"
      : "text-4xl lg:text-6xl";

/** Press notes on the neck; the chord they make, its alternatives and its notes appear beside. */
export function ChordFinder({
  strings,
  player,
  frets,
  onFretsChange,
}: {
  strings: readonly number[];
  player: StrumPlayerControls;
  frets: (number | null)[];
  onFretsChange: (frets: (number | null)[]) => void;
}) {
  const t = useTranslations("chords");
  const result = identify(frets, strings);
  const play = (shape: readonly (number | null)[]) =>
    void player.play("finder", strumShape(shape, strings));
  const show = (shape: readonly (number | null)[]) => {
    onFretsChange([...shape]);
    play(shape);
  };
  const clear = () => {
    if (player.playing === "finder") {
      player.stop();
    }
    onFretsChange(strings.map(() => null));
  };

  const example = voicingsFor(EXAMPLE, strings)[0]?.frets;
  const chord = result.kind === "chord" ? (result.names[0] ?? "") : null;
  const others = chord
    ? voicingsFor(chord, strings, { limit: OTHER_SHAPES + 1 })
        .map((voicing) => voicing.frets)
        .filter((shape) => shape.join() !== frets.join())
        .slice(0, OTHER_SHAPES)
    : [];
  const interval =
    result.kind === "interval"
      ? t(`intervals.${result.semitones}` as "intervals.1")
      : null;
  const big = chord ?? (result.kind === "note" ? (result.notes[0] ?? "") : "");
  const alternatives =
    result.kind === "chord"
      ? result.names.slice(1)
      : result.kind === "interval"
        ? result.names
        : [];

  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] md:items-start md:gap-10 lg:grid-cols-[23.75rem_minmax(0,1fr)] lg:gap-14">
      <Fretboard
        strings={strings}
        frets={frets}
        onChange={onFretsChange}
        className="order-last md:order-none"
      />
      <div className="flex min-w-0 flex-col gap-10">
        {/* One height for every state, so the neck below it stays put on a phone. */}
        <div
          className="flex h-42 flex-col justify-between lg:h-48"
          aria-live="polite"
        >
          {result.kind === "empty" ? (
            <div className="flex flex-col items-start gap-2">
              <p className="font-semibold text-2xl tracking-tight lg:text-3xl">
                {t("identifyTitle")}
              </p>
              <p className="max-w-md text-pretty text-muted-foreground text-sm min-[360px]:text-base">
                {t("identifyHint")}
              </p>
              {example && (
                <Button
                  variant="secondary"
                  className="mt-2 lg:mt-4"
                  onClick={() => show(example)}
                >
                  <Play className="fill-current" />
                  {t("example", { chord: EXAMPLE })}
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="flex h-20 items-center gap-4 lg:h-24">
                <p
                  className={cn(
                    "min-w-0 font-semibold",
                    big
                      ? cn(
                          "whitespace-nowrap text-chord leading-none tracking-[-0.05em]",
                          nameSize(big),
                        )
                      : "text-balance text-3xl leading-tight tracking-tight lg:text-4xl",
                  )}
                >
                  {big || interval || t("unknown")}
                </p>
                <Button
                  size="icon-lg"
                  aria-label={t("play", {
                    chord: big || interval || result.notes.join(" "),
                  })}
                  onClick={() => play(frets)}
                >
                  <Play className="size-5 fill-current" />
                </Button>
              </div>
              <p className="text-base text-muted-foreground">
                {t("notes", { notes: result.notes.join(" · ") })}
              </p>
              <div className="flex h-9 items-center gap-1.5">
                {alternatives.map((name) => (
                  <span
                    key={name}
                    className="flex h-9 min-w-0 items-center rounded-full bg-surface-2 px-3 font-semibold text-sm"
                  >
                    <span className="truncate">{name}</span>
                  </span>
                ))}
                <Button
                  variant="ghost"
                  size="sm"
                  className="-mr-3.5 ml-auto text-muted-foreground md:mr-0 md:ml-0 md:first:-ml-3.5"
                  onClick={clear}
                >
                  <Eraser />
                  {t("clear")}
                </Button>
              </div>
            </>
          )}
        </div>
        {chord && others.length > 0 && (
          <section className="hidden flex-col gap-3 md:flex">
            <SectionTitle>{t("otherShapes")}</SectionTitle>
            <div className={SHAPE_GRID}>
              {others.map((shape, index) => (
                <ShapeCard
                  key={shape.join()}
                  shape={shape}
                  label={t("variant", { chord, n: index + 1 })}
                  onClick={() => show(shape)}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
