"use client";

import { strumShape, voicingsFor } from "@chordtune/audio";
import {
  CHORD_SUFFIXES,
  isChord,
  NOTE_NAMES,
  parseChord,
  pitchClass,
} from "@chordtune/chord-sheet";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";

import { SectionTitle } from "@/components/headings";
import { Input } from "@/components/ui/input";
import type { StrumPlayerControls } from "@/features/rhythm/use-strum-player";
import { cn } from "@/lib/utils";

import { normalizeChordQuery } from "./chord-query";
import { SHAPE_GRID, ShapeCard } from "./shape-card";

const SEARCH_LIMIT = 12;

/** Type a chord or tap a root and a quality; every shape for it on the chosen instrument. */
export function ChordSearch({
  strings,
  player,
  query,
  onQueryChange,
}: {
  strings: readonly number[];
  player: StrumPlayerControls;
  query: string;
  onQueryChange: (query: string) => void;
}) {
  const t = useTranslations("chords");
  const chord = normalizeChordQuery(query);
  const parsed = parseChord(chord);
  const root = parsed?.root ?? "C";
  const suffix = parsed?.suffix ?? "";
  const shapes = isChord(chord)
    ? voicingsFor(chord, strings, { limit: SEARCH_LIMIT })
    : [];

  const chip = (label: string, active: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-10 items-center justify-center rounded-full border border-border bg-surface px-3.5 font-semibold text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
        active
          ? "border-transparent bg-primary text-primary-foreground"
          : "hover:bg-surface-2",
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          aria-invalid={chord !== "" && !isChord(chord)}
          aria-label={t("searchPlaceholder")}
          placeholder={t("searchPlaceholder")}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="h-12 rounded-full pr-5 pl-11 md:text-base"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-6 gap-1.5 sm:flex sm:flex-wrap">
          {NOTE_NAMES.map((name) =>
            chip(
              name,
              parsed !== null && pitchClass(parsed.root) === pitchClass(name),
              () => onQueryChange(name + suffix),
            ),
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CHORD_SUFFIXES.map((quality) =>
            chip(root + quality, parsed !== null && suffix === quality, () =>
              onQueryChange(root + quality),
            ),
          )}
        </div>
      </div>
      {chord !== "" && !isChord(chord) ? (
        <p className="text-muted-foreground">{t("notAChord")}</p>
      ) : shapes.length === 0 ? (
        <p className="text-muted-foreground">{t("noShape")}</p>
      ) : (
        <section className="flex flex-col gap-3">
          <SectionTitle note={t("tapToHear")}>
            {t("shapesFor", { chord })}
          </SectionTitle>
          <div className={SHAPE_GRID}>
            {shapes.map(({ frets }, index) => {
              const id = `search:${frets.join()}`;
              return (
                <ShapeCard
                  key={id}
                  shape={frets}
                  label={t("variant", { chord, n: index + 1 })}
                  active={player.playing === id}
                  onClick={() =>
                    void player.play(id, strumShape(frets, strings))
                  }
                />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
