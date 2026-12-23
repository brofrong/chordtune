"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5] as const;

export function formatSpeed(speed: number): string {
  return `${speed}×`;
}

/** Playback speed of the whole song: tempo and bars stay, time runs faster or slower. */
export function SpeedChips({
  speed,
  onChange,
  className,
}: {
  speed: number;
  onChange: (speed: number) => void;
  className?: string;
}) {
  const t = useTranslations("song");
  return (
    <div
      role="radiogroup"
      aria-label={t("speed")}
      className={cn(
        "flex w-fit gap-0.5 rounded-full border border-border bg-surface p-1",
        className,
      )}
    >
      {SPEEDS.map((value) => (
        // A styled toggle reads better as a button than <input type="radio">
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={value === speed}
          onClick={() => onChange(value)}
          className={cn(
            "min-h-9 min-w-11 rounded-full px-2 font-medium text-[13px] tabular-nums outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
            value === speed
              ? "bg-surface-2 text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {formatSpeed(value)}
        </button>
      ))}
    </div>
  );
}
