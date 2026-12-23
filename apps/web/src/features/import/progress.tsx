"use client";

import { useTranslations } from "next-intl";

/** Stages of `apps/transcriber`, and our own before them. */
const STAGES = [
  "upload",
  "queued",
  "download",
  "decode",
  "beats",
  "separate",
  "chords",
  "notes",
  "lyrics",
  "finish",
] as const;

/** How far the work is, and what is being done right now. */
export function Progress({
  stage,
  share,
}: {
  stage: string | null;
  /** 0–1; `null` while there is nothing to measure. */
  share: number | null;
}) {
  const t = useTranslations("import");
  const known = STAGES.find((name) => name === stage);
  const label = t(known ? `stages.${known}` : "stages.working");
  const percent = share === null ? null : Math.floor(share * 100);
  return (
    <div className="flex flex-col gap-3">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className="h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
          style={{ width: `${Math.max(2, percent ?? 0)}%` }}
        />
      </div>
      <p className="flex justify-between gap-4 text-muted-foreground">
        <span aria-live="polite">{label}</span>
        {percent !== null && <span className="tabular-nums">{percent}%</span>}
      </p>
    </div>
  );
}
