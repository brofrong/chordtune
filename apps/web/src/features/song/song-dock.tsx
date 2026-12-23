"use client";

import { Play, Square } from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { nextSpeed } from "@/features/zen/player-controls";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { formatSpeed } from "./speed-chips";

/** A floating bar with the song's main buttons, for when the ones under the title are off screen. */
export function SongDock({
  preview = false,
  listening,
  listenHint,
  onListen,
  speed,
  onSpeedChange,
  canPlay,
  onPlay,
}: {
  /** In the editor: above its mode switcher. */
  preview?: boolean;
  listening: boolean;
  /** «Бой A · 90 BPM», or the current section while playing. */
  listenHint: string;
  onListen: () => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  canPlay: boolean;
  onPlay: () => void;
}) {
  const t = useTranslations("song");
  const tZen = useTranslations("zen");
  return (
    <motion.div
      initial={{ y: 40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 40, opacity: 0 }}
      transition={spring.soft}
      className={cn(
        "pointer-events-none fixed inset-x-0 z-30 mx-auto px-3",
        preview
          ? "bottom-[calc(9.75rem+env(safe-area-inset-bottom))] md:bottom-24"
          : // Under the text column, so it stays off the chords beside it.
            "bottom-[calc(5.5rem+env(safe-area-inset-bottom))] max-w-6xl md:bottom-6 lg:px-8",
      )}
    >
      <div
        className={cn(
          "pointer-events-auto mx-auto flex max-w-md items-center gap-1 rounded-full border border-border bg-popover/90 p-1.5 shadow-lg backdrop-blur-xl",
          !preview && "lg:mx-0",
        )}
      >
        <button
          type="button"
          onClick={onListen}
          aria-pressed={listening}
          disabled={!canPlay}
          className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full pr-2 pl-1 text-left outline-none transition-colors hover:bg-surface-2/60 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2">
            {listening ? (
              <Square className="size-3.5 fill-current" />
            ) : (
              <Play className="ml-0.5 size-4" />
            )}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold text-sm leading-tight">
              {listening ? t("stop") : t("listen")}
            </span>
            <span className="block truncate text-muted-foreground text-xs leading-tight">
              {listenHint}
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-label={tZen("speed", { speed: formatSpeed(speed) })}
          onClick={() => onSpeedChange(nextSpeed(speed))}
          className={cn(
            "h-11 min-w-11 shrink-0 rounded-full px-1 font-semibold text-muted-foreground text-sm tabular-nums outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring",
            speed !== 1 && "text-chord hover:text-chord",
          )}
        >
          {formatSpeed(speed)}
        </button>
        <button
          type="button"
          disabled={!canPlay}
          onClick={onPlay}
          className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-4 font-semibold text-primary-foreground text-sm outline-none transition-colors hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50"
        >
          <Play className="size-4 fill-current max-[359px]:hidden" />
          {t("playAlong")}
        </button>
      </div>
    </motion.div>
  );
}
