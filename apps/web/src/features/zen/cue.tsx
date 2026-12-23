"use client";

import { useTranslations } from "next-intl";
import { memo } from "react";

import { ChordDiagram } from "@/features/chords/chord-diagram";
import { cn } from "@/lib/utils";

import type { Cell } from "./breakdown";

/** Big enough to read over the guitar, small enough to stay beside its diagram at 320 px. */
function titleSize(title: string, named: boolean, next: boolean): string {
  if (!named) {
    return "whitespace-nowrap text-[4.3cqw] @max-[500px]:text-[5cqw] @max-[355px]:text-[4.7cqw] low:text-xl";
  }
  if (title.length > 5) {
    return "break-words text-[4.4cqw] @max-[500px]:text-[4.8cqw] low:text-2xl";
  }
  if (title.length > 3) {
    return "whitespace-nowrap text-[6cqw] @max-[500px]:text-[6.4cqw] low:text-3xl";
  }
  return cn(
    "whitespace-nowrap text-[8.4cqw] low:text-4xl",
    !next && "text-[9.6cqw] low:text-4xl",
  );
}

/** «Сейчас» or «Дальше»: the chord with its shape. No `cell` is the end of the song. */
export const Cue = memo(function Cue({
  cell,
  next = false,
  section,
}: {
  cell?: Cell;
  next?: boolean;
  /** Set when the cue is in another section, to name it. */
  section?: string | null;
}) {
  const t = useTranslations("zen");
  const title = cell?.chord ?? (cell ? t("tab") : "");

  return (
    <div
      className={cn(
        "flex min-w-0 items-center justify-between gap-1",
        next
          ? "border-border border-l pl-5 text-foreground/85 [--chord:color-mix(in_oklab,var(--foreground)_85%,var(--background))] @max-[500px]:pl-2.5"
          : "text-chord",
      )}
    >
      <div className="min-w-0">
        <span
          className={cn(
            "block font-medium text-[13px] @max-[500px]:text-xs",
            next && "text-muted-foreground",
          )}
        >
          {!cell ? t("final") : next ? t("next") : t("now")}
        </span>
        {title && (
          <strong
            className={cn(
              "block font-semibold tracking-[-0.04em]",
              // Sizes first: a text size resets the line height.
              titleSize(title, Boolean(cell?.chord), next),
              "mt-1 leading-[1.12]",
            )}
          >
            {title}
          </strong>
        )}
        {section && (
          <small className="mt-0.5 block text-muted-foreground text-sm @max-[500px]:text-xs">
            {section}
          </small>
        )}
      </div>
      {cell?.shape && (
        <ChordDiagram
          frets={cell.shape}
          className="h-auto w-[clamp(2.875rem,16cqw,8.5rem)] shrink-0 low:w-16"
        />
      )}
    </div>
  );
});
