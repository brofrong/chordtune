"use client";

import { chordKey, type TimelineEvent } from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { ChordDiagram } from "@/features/chords/chord-diagram";
import type { ChordBrowser } from "@/features/chords/chord-panel";
import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";

/** The shapes of the song's chords, the sounding one lit. */
export function ShapeRail({
  browser,
  player,
  events,
  onPick,
  side = false,
  className,
}: {
  browser: ChordBrowser;
  player: SongPlayer;
  events: readonly TimelineEvent[];
  onPick: (chord: string, anchor: Element) => void;
  /** A column beside the song; otherwise a strip that scrolls sideways. */
  side?: boolean;
  className?: string;
}) {
  const t = useTranslations("chords");
  const chords = useMemo(
    () =>
      events.flatMap((event) =>
        event.kind === "chord"
          ? [{ start: event.start, chord: chordKey(event.chord) }]
          : [],
      ),
    [events],
  );
  const [now, setNow] = useState<string | null>(null);
  useEffect(
    () =>
      player.onFrame((bar) =>
        setNow(
          bar > 0 || player.getState().playing
            ? (chords.findLast(({ start }) => start <= bar + 1e-6)?.chord ??
                null)
            : null,
        ),
      ),
    [player, chords],
  );
  if (browser.chords.length === 0) {
    return null;
  }
  return (
    <aside
      aria-label={t("title")}
      className={cn(
        "print:hidden",
        side
          ? "sticky top-24 grid max-h-[calc(100dvh-13rem)] w-44 shrink-0 grid-cols-2 content-start gap-x-2 gap-y-3 self-start overflow-y-auto pt-3 [scrollbar-width:none]"
          : "-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]",
        className,
      )}
    >
      {browser.chords.map((chord) => {
        const shape = browser.variants(chord)[browser.index(chord)];
        const label = browser.label(chord);
        return (
          <button
            key={chord}
            type="button"
            aria-label={label}
            onClick={(event) => onPick(chord, event.currentTarget)}
            className={cn(
              "flex shrink-0 flex-col items-center gap-0.5 rounded-xl px-1 pt-1.5 pb-1 outline-none transition-colors duration-300 hover:bg-surface-2/60 focus-visible:ring-3 focus-visible:ring-ring",
              chord === now && "bg-primary/18",
            )}
          >
            <span className="font-semibold text-chord text-sm leading-tight">
              {label}
            </span>
            {shape ? (
              <ChordDiagram frets={shape} size="sm" />
            ) : (
              <span className="flex h-20 w-16 items-center text-muted-foreground text-xs">
                {t("noShape")}
              </span>
            )}
          </button>
        );
      })}
    </aside>
  );
}
