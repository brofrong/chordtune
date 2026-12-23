"use client";

import { AudioLines, ClipboardPaste, PenLine, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Link } from "@/i18n/navigation";

import { PasteNoteSheet } from "./paste-note-sheet";

const optionClass =
  "flex w-full items-center gap-3 rounded-[18px] p-2 text-left outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring/50";

/** The add button beside the search, with the ways to add a song. */
export function CreateSongMenu() {
  const t = useTranslations("songs");
  const [open, setOpen] = useState(false);
  const [pasting, setPasting] = useState(false);

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              aria-label={t("add")}
              className="size-13 border-0 p-0 md:h-14 md:w-auto md:px-6 md:text-base"
            />
          }
        >
          <Plus className="size-5" />
          <span className="hidden md:inline">{t("addShort")}</span>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={8}
          aria-label={t("add")}
          className="w-80 max-w-[calc(100vw-2rem)] gap-1 p-1.5"
        >
          <Link href="/songs/new" className={optionClass}>
            <OptionBody
              icon={PenLine}
              tone="bg-tile-1"
              title={t("write")}
              hint={t("writeHint")}
            />
          </Link>
          <Link href="/songs/import" className={optionClass}>
            <OptionBody
              icon={AudioLines}
              tone="bg-tile-3"
              title={t("import")}
              hint={t("importHint")}
            />
          </Link>
          <button
            type="button"
            className={optionClass}
            onClick={() => {
              setOpen(false);
              setPasting(true);
            }}
          >
            <OptionBody
              icon={ClipboardPaste}
              tone="bg-tile-2"
              title={t("paste")}
              hint={t("pasteHint")}
            />
          </button>
        </PopoverContent>
      </Popover>
      {/* Outside the popover: it must stay when the popover closes. */}
      <PasteNoteSheet open={pasting} onOpenChange={setPasting} />
    </>
  );
}

function OptionBody({
  icon: Icon,
  tone,
  title,
  hint,
}: {
  icon: typeof Plus;
  tone: string;
  title: string;
  hint: string;
}) {
  return (
    <>
      <span
        className={`flex size-11 shrink-0 items-center justify-center rounded-[14px] text-on-pastel ${tone}`}
      >
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-base">{title}</span>
        <span className="block text-balance text-muted-foreground text-xs">
          {hint}
        </span>
      </span>
    </>
  );
}
