"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { useKnownChords } from "./known-chords";
import { KnownChordsSheet } from "./known-chords-sheet";

export const FILTERS = ["easy", "noBarre", "known", "tabs"] as const;
export type Filter = (typeof FILTERS)[number];

/** The chosen filters as the API takes them. */
export function filterInput(filters: readonly Filter[], known: string[]) {
  return {
    ...(filters.includes("easy") && { easy: true }),
    ...(filters.includes("noBarre") && { noBarre: true }),
    ...(filters.includes("tabs") && { tabs: true }),
    ...(filters.includes("known") && { chords: known }),
  };
}

export function SongFilters({
  value,
  onChange,
}: {
  value: Filter[];
  onChange: (value: Filter[]) => void;
}) {
  const t = useTranslations("songs");
  const { chords } = useKnownChords();
  const [choosing, setChoosing] = useState(false);

  const toggle = (filter: Filter) => {
    if (value.includes(filter)) {
      onChange(value.filter((item) => item !== filter));
    } else if (filter === "known" && chords.length === 0) {
      setChoosing(true);
    } else {
      onChange([...value, filter]);
    }
  };

  return (
    <>
      <fieldset className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:px-0">
        <legend className="sr-only">{t("filters")}</legend>
        {FILTERS.map((filter) => {
          const on = value.includes(filter);
          return (
            <span
              key={filter}
              className={cn(
                "inline-flex h-9 shrink-0 items-center rounded-full font-medium text-sm transition-colors",
                on
                  ? "bg-primary text-primary-foreground"
                  : "bg-surface-2 text-muted-foreground hover:text-foreground",
              )}
            >
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(filter)}
                className="h-full rounded-full px-3.5 outline-none focus-visible:ring-3 focus-visible:ring-ring"
              >
                {t(`filter.${filter}`)}
              </button>
              {filter === "known" && on && (
                <button
                  type="button"
                  aria-label={t("knownEdit")}
                  title={t("knownEdit")}
                  onClick={() => setChoosing(true)}
                  className="-ml-2 flex size-9 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
            </span>
          );
        })}
      </fieldset>
      <KnownChordsSheet
        open={choosing}
        onOpenChange={setChoosing}
        onDone={() => {
          setChoosing(false);
          if (!value.includes("known")) {
            onChange([...value, "known"]);
          }
        }}
      />
    </>
  );
}
