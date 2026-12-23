"use client";

import { memo, useEffect, useRef } from "react";

import type { ActiveBeat } from "@/features/rhythm/playback";
import { TabStaff } from "@/features/tab/tab-staff";

import type { Cell } from "./breakdown";

/** A solo in the chords view: the author's tab as written, under its section's name. */
export const SoloView = memo(function SoloView({
  cell,
  title,
  tempo,
  onBeat,
}: {
  cell: Cell;
  title: string;
  tempo: string;
  onBeat: (section: number, line: number, beat: ActiveBeat) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { source, written } = cell;
  useEffect(() => {
    root.current
      ?.querySelector("[data-active-row]")
      ?.scrollIntoView({ block: "nearest" });
  }, [written]);
  if (source.kind !== "tab") {
    return null;
  }
  return (
    <div ref={root}>
      <p className="mb-3 flex items-baseline justify-between gap-3">
        <b className="min-w-0 truncate font-semibold text-xl tracking-[-0.03em] @max-[500px]:text-[17px]">
          {title}
        </b>
        <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
          {tempo}
        </span>
      </p>
      <TabStaff
        block={source.block}
        activeBeat={written ?? null}
        onBeat={(beat) => onBeat(source.section, source.line, beat)}
      />
    </div>
  );
});
