"use client";

import { noteName } from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";
import { Fragment } from "react";

import { cn } from "@/lib/utils";

const MARKERS = new Set([3, 5, 7, 9, 12]);

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

/** Lower strings are thicker: about 3.5px for a guitar's low E, 1.25px for its high one. */
const stringWidth = (open: number) =>
  Math.min(4.5, Math.max(1.25, 7.25 - open * 0.094));

/** Dots sit between the strings: one in the middle, two at the octave. */
const inlays = (fret: number, strings: number) => {
  if (fret !== 12) {
    return ["50%"];
  }
  const side = Math.max(1, Math.round(strings / 3));
  return [percent(side, strings), percent(strings - side, strings)];
};

/**
 * A vertical neck to press notes on: one note per string, tap again to lift it; the row above
 * the nut switches a string between open (`o`) and not played (`×`).
 */
export function Fretboard({
  strings,
  frets,
  onChange,
  fretCount = 12,
  className,
}: {
  /** Open strings as MIDI notes, thickest first. */
  strings: readonly number[];
  frets: (number | null)[];
  onChange: (frets: (number | null)[]) => void;
  /** Minimum rows to draw; a shape fretted further out still shows in full. */
  fretCount?: number;
  className?: string;
}) {
  const t = useTranslations("chords");
  const set = (string: number, fret: number | null) =>
    onChange(strings.map((_, i) => (i === string ? fret : (frets[i] ?? null))));
  const highest = Math.max(
    0,
    ...frets.filter((fret): fret is number => fret !== null),
  );
  const rows = Math.max(fretCount, highest);
  const rowNumbers = Array.from({ length: rows }, (_, i) => i + 1);
  const columns = {
    gridTemplateColumns: `repeat(${strings.length}, minmax(0, 1fr))`,
  };
  // Frets run from the first string to the last one; strings stand in the middle of their column.
  const edge = percent(0.5, strings.length);

  return (
    <div
      className={cn(
        "grid w-full select-none grid-cols-[1.75rem_minmax(0,1fr)] overflow-hidden rounded-3xl bg-neck pr-3 pb-5",
        className,
      )}
    >
      <span />
      <div className="grid pt-2" style={columns}>
        {strings.map((open, string) => {
          const fret = frets[string] ?? null;
          return (
            <button
              // Index as key: strings are positional
              key={string}
              type="button"
              aria-label={t("openString", { note: noteName(open) })}
              aria-pressed={fret === 0}
              onClick={() => set(string, fret === 0 ? null : 0)}
              className={cn(
                "flex h-14 flex-col items-center justify-center gap-1 rounded-xl font-semibold text-foreground/70 text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring",
                fret !== null && "text-foreground",
              )}
            >
              {noteName(open)}
              <span className="flex h-4 items-center font-normal text-xl leading-none">
                {fret === 0 && (
                  <span className="size-3.5 rounded-full border-[2.5px] border-chord" />
                )}
                {fret === null && "×"}
              </span>
            </button>
          );
        })}
      </div>
      <div>
        {rowNumbers.map((fret) => (
          <span
            key={fret}
            className="flex h-12 items-center justify-center text-foreground/70 text-xs tabular-nums"
          >
            {MARKERS.has(fret) ? fret : ""}
          </span>
        ))}
      </div>
      <div className="relative">
        {/* The strings run on past the last fret to the edge of the panel. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -bottom-5"
        >
          {strings.map((open, string) => (
            <span
              // Index as key: strings are positional
              key={string}
              className="absolute inset-y-0 -translate-x-1/2 bg-neck-string"
              style={{
                left: percent(string + 0.5, strings.length),
                width: stringWidth(open),
              }}
            />
          ))}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <span
            className="absolute -top-0.5 h-1.5 rounded-full bg-foreground"
            style={{
              left: `calc(${edge} - 3px)`,
              right: `calc(${edge} - 3px)`,
            }}
          />
          {rowNumbers.map((fret) => (
            <Fragment key={fret}>
              <span
                className="absolute h-0.5 -translate-y-1/2 bg-foreground/20"
                style={{ top: percent(fret, rows), left: edge, right: edge }}
              />
              {MARKERS.has(fret) &&
                inlays(fret, strings.length).map((left) => (
                  <span
                    key={left}
                    className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/20"
                    style={{ top: percent(fret - 0.5, rows), left }}
                  />
                ))}
            </Fragment>
          ))}
        </div>
        <div className="relative grid" style={columns}>
          {rowNumbers.map((fret) =>
            strings.map((open, string) => {
              const pressed = frets[string] === fret;
              return (
                <button
                  key={`${string}:${fret}`}
                  type="button"
                  aria-label={t("fret", { note: noteName(open), fret })}
                  aria-pressed={pressed}
                  onClick={() => set(string, pressed ? null : fret)}
                  className="group flex h-12 items-center justify-center outline-none"
                >
                  <span
                    className={cn(
                      "flex size-9 items-center justify-center rounded-full font-bold text-sm transition-colors group-focus-visible:ring-3 group-focus-visible:ring-ring",
                      pressed
                        ? "zoom-in-50 animate-in bg-primary text-primary-foreground duration-150 motion-reduce:animate-none"
                        : "group-hover:bg-foreground/15",
                    )}
                  >
                    {pressed && noteName(open + fret)}
                  </span>
                </button>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}
