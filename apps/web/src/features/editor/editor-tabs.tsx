"use client";

import { PART_INSTRUMENTS, type PartInstrument } from "@chordtune/chord-sheet";
import { Plus, Settings2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import type { EditPart } from "./parts/part";

/** Tabs that are not a part; ids of parts have a number or a name of an instrument. */
export const SONG = "/song";
export const TEXT = "/text";

const tabClass =
  "relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-surface-2 aria-selected:text-foreground md:h-9";

/** «Песня», every part and «Текст». A tap on the open part opens its settings. */
export function EditorTabs({
  parts,
  shown,
  canAdd,
  onOpen,
  onAdd,
}: {
  parts: readonly EditPart[];
  shown: string;
  canAdd: boolean;
  onOpen: (id: string) => void;
  onAdd: (instrument: PartInstrument) => void;
}) {
  const t = useTranslations("editor");
  const [adding, setAdding] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [shown]);
  const tabs = [
    { id: SONG, name: t("tabs.song") },
    ...parts.map(({ id, name }) => ({ id, name: name || id })),
  ];
  return (
    <div
      role="tablist"
      aria-label={t("tabs.label")}
      className="flex shrink-0 items-center py-1.5 pr-2 md:px-6"
    >
      <div
        ref={strip}
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-2 [scrollbar-width:none] md:px-0"
      >
        {tabs.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={shown === id}
            title={id !== SONG && shown === id ? t("part.settings") : undefined}
            onClick={() => onOpen(id)}
            className={tabClass}
          >
            {name}
            {id !== SONG && shown === id && (
              <Settings2 aria-hidden className="size-3.5 opacity-60" />
            )}
          </button>
        ))}
        <Popover open={adding} onOpenChange={setAdding}>
          <PopoverTrigger
            aria-label={t("part.add")}
            title={t("part.add")}
            disabled={!canAdd}
            className={cn(
              tabClass,
              "w-10 justify-center px-0 disabled:opacity-40",
            )}
          >
            <Plus className="size-4.5" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-52 gap-0 p-1.5">
            {PART_INSTRUMENTS.map((instrument) => (
              <button
                key={instrument}
                type="button"
                onClick={() => {
                  setAdding(false);
                  onAdd(instrument);
                }}
                className="flex min-h-11 items-center rounded-xl px-3 text-left outline-none hover:bg-surface-2 focus-visible:bg-surface-2 md:min-h-9"
              >
                {t(`part.instruments.${instrument}`)}
              </button>
            ))}
          </PopoverContent>
        </Popover>
      </div>
      <button
        type="button"
        role="tab"
        aria-selected={shown === TEXT}
        onClick={() => onOpen(TEXT)}
        className={cn(tabClass, "ml-1")}
      >
        {t("tabs.text")}
      </button>
    </div>
  );
}
