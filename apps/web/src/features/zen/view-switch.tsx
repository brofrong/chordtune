"use client";

import { AudioLines, ListMusic } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

import type { PlayerView } from "./breakdown";

const LABELS = {
  breakdown: "viewBreakdown",
  chords: "viewChords",
  text: "viewText",
} as const;
const ICONS = { breakdown: AudioLines, chords: null, text: ListMusic };

/** Breakdown, chords or the whole text; the breakdown only where a song has notes to show. */
export function ViewSwitch({
  view,
  breakdown,
  onChange,
}: {
  view: PlayerView;
  breakdown: boolean;
  onChange: (view: PlayerView) => void;
}) {
  const t = useTranslations("zen");
  const views: PlayerView[] = breakdown
    ? ["breakdown", "chords", "text"]
    : ["chords", "text"];
  return (
    <nav
      aria-label={t("viewLabel")}
      className="mx-(--pad) mb-4 flex shrink-0 gap-1 rounded-full border border-border bg-surface p-1 short:mb-2.5 wide:absolute wide:top-1/2 wide:right-(--pad) wide:z-10 wide:m-0 wide:w-[26rem] wide:-translate-y-1/2 low:mx-0 low:mb-0 low:flex-1"
    >
      {views.map((id) => {
        const Icon = ICONS[id];
        return (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => onChange(id)}
            className={cn(
              "relative flex min-h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium text-muted-foreground text-sm outline-none transition-colors before:absolute before:-inset-y-1 before:inset-x-0 hover:text-foreground focus-visible:ring-2 focus-visible:ring-chord @max-[500px]:text-[13px]",
              view === id && "bg-surface-2 text-foreground",
            )}
          >
            {Icon && (
              <Icon
                aria-hidden
                className={cn(
                  "size-4 @max-[355px]:hidden",
                  view === id && "text-chord",
                )}
              />
            )}
            {t(LABELS[id])}
          </button>
        );
      })}
    </nav>
  );
}
