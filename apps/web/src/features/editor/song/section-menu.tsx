"use client";

import type { Rhythm, Section } from "@chordtune/chord-sheet";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CopyPlus,
  Merge,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import {
  deleteSection,
  duplicateSection,
  mergeSection,
  moveSection,
  type Song,
  updateSection,
} from "../model/structure";
import { MAX_TEMPO, MIN_TEMPO } from "../song-meta";

export type SongEdit = (
  change: (song: Song) => Song,
  options?: { merge?: string },
) => void;

export const menuItem =
  "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left outline-none hover:bg-surface-2 focus-visible:bg-surface-2 disabled:opacity-40 md:min-h-9 [&_svg]:size-4 [&_svg]:text-muted-foreground";

/** The name of a section; a tap on it opens everything there is to do with it. */
export function SectionHeader({
  section,
  index,
  count,
  rhythms,
  onEdit,
}: {
  section: Section;
  index: number;
  count: number;
  rhythms: readonly Rhythm[];
  onEdit: SongEdit;
}) {
  const t = useTranslations("editor.song");
  const [open, setOpen] = useState(false);
  const run = (change: (song: Song) => Song) => () => {
    setOpen(false);
    onEdit(change);
  };
  const details = [
    section.rhythm ? `@${section.rhythm}` : null,
    section.tempo ? `${section.tempo} BPM` : null,
  ].filter(Boolean);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          "-ml-2 flex h-9 w-fit max-w-full items-center gap-1.5 rounded-lg px-2 font-semibold text-sm outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring",
          !section.label && "font-normal text-muted-foreground",
        )}
      >
        <span className="truncate">{section.label ?? t("noName")}</span>
        {details.length > 0 && (
          <span className="font-normal text-muted-foreground text-xs">
            {details.join(" · ")}
          </span>
        )}
        <ChevronDown aria-hidden className="size-3.5 opacity-50" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-0.5 p-1.5">
        <div className="flex flex-col gap-2 p-1.5">
          <Input
            aria-label={t("sectionName")}
            placeholder={t("sectionName")}
            maxLength={60}
            value={section.label ?? ""}
            onChange={(event) =>
              onEdit(
                (song) =>
                  updateSection(song, index, {
                    label: event.target.value.replace(/[[\]]/g, "") || null,
                  }),
                { merge: "section" },
              )
            }
            onKeyDown={(event) => event.key === "Enter" && setOpen(false)}
          />
          {rhythms.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-auto pl-1.5 text-muted-foreground">
                {t("rhythm")}
              </span>
              {[null, ...rhythms.map(({ key }) => key)].map((key) => (
                <button
                  key={key ?? "none"}
                  type="button"
                  aria-pressed={section.rhythm === key}
                  onClick={() =>
                    onEdit((song) =>
                      updateSection(song, index, { rhythm: key }),
                    )
                  }
                  className="flex h-9 min-w-9 items-center justify-center rounded-lg px-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-surface-2 aria-pressed:text-chord"
                >
                  {key ?? t("noRhythm")}
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center justify-between gap-3 pl-1.5 text-muted-foreground">
            {t("tempo")}
            <Input
              type="number"
              inputMode="numeric"
              min={MIN_TEMPO}
              max={MAX_TEMPO}
              placeholder={t("asSong")}
              className="w-32 text-foreground"
              defaultValue={section.tempo ?? ""}
              onBlur={(event) => {
                const { value } = event.target;
                const tempo = value
                  ? Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Number(value)))
                  : null;
                if (tempo !== section.tempo) {
                  onEdit((song) => updateSection(song, index, { tempo }));
                }
              }}
            />
          </label>
        </div>
        <button
          type="button"
          className={menuItem}
          onClick={run((song) => duplicateSection(song, index))}
        >
          <CopyPlus />
          {t("duplicateSection")}
        </button>
        <button
          type="button"
          className={menuItem}
          disabled={index === 0}
          onClick={run((song) => moveSection(song, index, index - 1))}
        >
          <ArrowUp />
          {t("up")}
        </button>
        <button
          type="button"
          className={menuItem}
          disabled={index === count - 1}
          onClick={run((song) => moveSection(song, index, index + 1))}
        >
          <ArrowDown />
          {t("down")}
        </button>
        <button
          type="button"
          className={menuItem}
          disabled={index === 0}
          onClick={run((song) => mergeSection(song, index))}
        >
          <Merge />
          {t("mergeSection")}
        </button>
        <button
          type="button"
          className={cn(menuItem, "text-destructive [&_svg]:text-destructive")}
          onClick={run((song) => deleteSection(song, index))}
        >
          <Trash2 />
          {t("deleteSection")}
        </button>
      </PopoverContent>
    </Popover>
  );
}
