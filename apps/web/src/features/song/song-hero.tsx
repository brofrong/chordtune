"use client";

import {
  AudioLines,
  Grid3x3,
  Headphones,
  ListMusic,
  Play,
  Square,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import type { PlayerView } from "@/features/zen/breakdown";
import { cn } from "@/lib/utils";

import { SpeedChips } from "./speed-chips";

/** A quiet fact about the song: its key, tempo or tuning. */
export function Fact({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-9 items-center rounded-full bg-surface-2 px-3.5 font-medium text-sm tabular-nums">
      {children}
    </span>
  );
}

/** Play along or just listen, and how fast. */
export function PlayButtons({
  listening,
  listenHint,
  onListen,
  speed,
  onSpeedChange,
  canPlay,
  onPlay,
}: {
  listening: boolean;
  /** «Бой A», «90 BPM», or the current section while playing. */
  listenHint: string[];
  onListen: () => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  canPlay: boolean;
  onPlay: () => void;
}) {
  const t = useTranslations("song");
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex gap-2">
        <Button
          size="lg"
          disabled={!canPlay}
          onClick={onPlay}
          className="h-13 min-w-0 flex-1 px-4 font-semibold"
        >
          <Play className="size-5 fill-current" />
          {t("playAlong")}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          disabled={!canPlay}
          aria-pressed={listening}
          onClick={onListen}
          className="h-13 min-w-39 px-4 font-semibold"
        >
          {listening ? (
            <Square className="size-4 fill-current" />
          ) : (
            <Headphones className="size-5" />
          )}
          {listening ? t("stop") : t("listen")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <SpeedChips speed={speed} onChange={onSpeedChange} />
        <p className="flex min-w-16 flex-1 flex-wrap gap-x-2 text-muted-foreground text-xs leading-snug sm:text-sm">
          {listenHint.map((part) => (
            <span key={part} className="max-w-full truncate">
              {part}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}

const VIEWS = [
  {
    id: "breakdown",
    label: "viewBreakdown",
    hint: "breakdownHint",
    icon: AudioLines,
    tile: "bg-tile-1",
  },
  {
    id: "chords",
    label: "viewChords",
    hint: "chordsHint",
    icon: Grid3x3,
    tile: "bg-tile-2",
  },
  {
    id: "text",
    label: "viewText",
    hint: "textHint",
    icon: ListMusic,
    tile: "bg-tile-3",
  },
] as const;

/** The player's views, each opened directly. */
export function ViewTiles({
  breakdown,
  canPlay,
  onOpen,
}: {
  /** The song has notes to break down. */
  breakdown: boolean;
  canPlay: boolean;
  onOpen: (view: PlayerView) => void;
}) {
  const t = useTranslations("song");
  const tZen = useTranslations("zen");
  const views = VIEWS.filter(({ id }) => breakdown || id !== "breakdown");
  return (
    <div
      className={cn(
        "grid gap-2 md:gap-3",
        breakdown ? "grid-cols-3" : "grid-cols-2",
      )}
    >
      {views.map(({ id, label, hint, icon: Icon, tile }) => (
        <button
          key={id}
          type="button"
          disabled={!canPlay}
          onClick={() => onOpen(id)}
          className="flex min-w-0 flex-col items-start gap-2.5 rounded-2xl border border-border bg-surface p-3 text-left outline-none transition-[background-color,transform] hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 max-[359px]:p-2.5 md:flex-row md:items-center md:gap-3"
        >
          <span
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-[13px] text-on-pastel",
              tile,
            )}
          >
            <Icon aria-hidden className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-sm leading-tight md:text-base">
              {tZen(label)}
            </span>{" "}
            <span className="mt-0.5 block text-muted-foreground text-xs leading-snug">
              {t(hint)}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
