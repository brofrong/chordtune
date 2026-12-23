"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { BARRE_CHORDS, OPEN_CHORDS, useKnownChords } from "./known-chords";

/** Where the player marks the chords they know. */
export function KnownChordsSheet({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const t = useTranslations("songs");
  const { chords, setChords } = useKnownChords();
  const group = (title: string, options: readonly string[]) => (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2.5 text-muted-foreground text-sm">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((chord) => {
          const on = chords.includes(chord);
          return (
            <button
              key={chord}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setChords(
                  on
                    ? chords.filter((item) => item !== chord)
                    : [...chords, chord],
                )
              }
              className={cn(
                "h-11 min-w-13 rounded-full px-3.5 font-medium text-base outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
                on
                  ? "bg-primary text-primary-foreground"
                  : "bg-surface-2 hover:bg-foreground/15",
              )}
            >
              {chord}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[85dvh] w-full max-w-xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle className="font-semibold text-lg">
            {t("knownTitle")}
          </SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-5 overflow-y-auto px-4">
          {group(t("knownOpen"), OPEN_CHORDS)}
          {group(t("knownBarre"), BARRE_CHORDS)}
        </div>
        <div className="px-4 pb-4">
          <Button
            size="lg"
            className="w-full"
            disabled={chords.length === 0}
            onClick={onDone}
          >
            {t("knownDone")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
