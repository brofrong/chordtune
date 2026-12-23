"use client";

import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

import { ChordDiagram } from "./chord-diagram";

/** A grid of `ShapeCard`s that fills the width it is given. */
export const SHAPE_GRID =
  "grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] sm:gap-3";

/** One shape of a chord as a card to tap. */
export function ShapeCard({
  shape,
  label,
  active = false,
  pressed,
  onClick,
}: {
  shape: readonly (number | null)[];
  label: string;
  /** Outlined: it is ringing or it is the chosen one. */
  active?: boolean;
  /** For a card that is a choice: whether it is the chosen one, marked with a tick. */
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "relative flex items-center justify-center rounded-2xl border border-border bg-surface py-3 pr-3 pl-1 outline-none transition-colors hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring",
        active && "border-chord ring-1 ring-chord",
      )}
    >
      {/* The diagram keeps room for a fret number on its left; the padding evens it out. */}
      <ChordDiagram frets={shape} className="h-auto w-full max-w-26" />
      {pressed && (
        <span className="absolute -top-1.5 -right-1.5 flex size-5.5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}
