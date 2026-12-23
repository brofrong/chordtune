"use client";

import { Repeat } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";
import type { Block } from "./sheet";
import { usePlayerState } from "./use-player";

/** «Припев ↻»: a tap plays this part of the song over and over, another lets it go on. */
export function SectionName({
  player,
  block: { label, span },
}: {
  player: SongPlayer;
  block: Pick<Block, "label" | "span">;
}) {
  const t = useTranslations("player");
  const looped = usePlayerState(
    player,
    ({ loop }) => span !== null && loop?.from === span.start,
  );
  if (!span) {
    return label;
  }
  return (
    <button
      type="button"
      aria-pressed={looped}
      aria-label={t("loopPart", { name: label ?? "" })}
      title={t("loop")}
      onClick={() => {
        if (looped) {
          player.setLoop(null);
          return;
        }
        player.setLoop({ from: span.start, to: span.end });
        player.seek(span.start);
      }}
      className={cn(
        "relative inline-flex max-w-full items-center gap-1.5 rounded-full text-left outline-none transition-colors before:absolute before:-inset-2.5 before:content-[''] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring",
        looped && "text-chord hover:text-chord",
      )}
    >
      <span className="truncate">{label}</span>
      <Repeat
        aria-hidden
        className={cn(
          "size-[1em] shrink-0 print:hidden",
          !looped && "opacity-50",
        )}
      />
    </button>
  );
}
