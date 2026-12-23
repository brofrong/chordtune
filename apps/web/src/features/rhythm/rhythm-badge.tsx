import type { Rhythm } from "@chordtune/chord-sheet";

import { cn } from "@/lib/utils";

import { rhythmColor } from "./rhythm-colors";
import { RhythmStrip } from "./rhythm-strip";

/** `A Шестёрка ↓·↓↑·↑↓↑` — key badge, optionally with the name, or the name and pattern. */
export function RhythmBadge({
  rhythmKey,
  rhythm,
  showName = false,
  showPattern = false,
  className,
}: {
  rhythmKey: string;
  rhythm?: Rhythm;
  /** The name inside the badge. */
  showName?: boolean;
  showPattern?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span
        className={cn(
          "inline-flex h-6 min-w-6 shrink-0 items-center justify-center gap-1.5 rounded-full px-2 font-semibold text-xs",
          rhythmColor(rhythmKey),
        )}
      >
        {rhythmKey}
        {showName && rhythm?.name && (
          <span className="max-w-32 truncate font-medium">{rhythm.name}</span>
        )}
      </span>
      {showPattern && rhythm && (
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium text-sm">{rhythm.name}</span>
          <RhythmStrip rhythm={rhythm} className="flex-wrap text-xs" />
        </span>
      )}
    </span>
  );
}
