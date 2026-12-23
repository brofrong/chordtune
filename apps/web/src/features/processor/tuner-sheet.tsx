"use client";

import { DEFAULT_ANALYZER_SETTINGS, type TunerFrame } from "@chordtune/audio";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { openTuner } from "./live-rig";

const IN_TUNE_CENTS = 3;
const SILENT_AFTER_MS = 1200;

/** A tuner on the same input: the guitar is silent while it is open. */
export function TunerSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("processor");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-xl">
        <SheetHeader className="pb-0">
          <SheetTitle>{t("tuner")}</SheetTitle>
          <SheetDescription>{t("tunerHint")}</SheetDescription>
        </SheetHeader>
        {open && <Needle />}
      </SheetContent>
    </Sheet>
  );
}

function Needle() {
  const [heard, setHeard] = useState<{ note: string; cents: number } | null>(
    null,
  );
  const needle = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let last = 0;
    let shown = "";
    let steady = 0;
    const onFrame = ({ note }: TunerFrame) => {
      const now = performance.now();
      if (!note) {
        if (shown && now - last > SILENT_AFTER_MS) {
          shown = "";
          setHeard(null);
        }
        return;
      }
      last = now;
      steady += (note.cents - steady) * (shown.startsWith(note.name) ? 0.3 : 1);
      const cents = Math.round(steady);
      if (needle.current) {
        needle.current.style.left = `${50 + Math.max(-50, Math.min(50, steady))}%`;
      }
      const next = `${note.name}${note.octave}/${cents}`;
      if (next === shown) return;
      shown = next;
      setHeard({ note: `${note.name}${note.octave}`, cents });
    };
    let close: (() => void) | null = null;
    let gone = false;
    void openTuner(DEFAULT_ANALYZER_SETTINGS, onFrame).then((stop) => {
      if (gone) stop();
      else close = stop;
    });
    return () => {
      gone = true;
      close?.();
    };
  }, []);

  const inTune = heard !== null && Math.abs(heard.cents) <= IN_TUNE_CENTS;
  return (
    <div className="flex flex-col items-center gap-6 px-6 pt-2 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
      <output
        className={cn(
          "font-semibold text-8xl leading-none tracking-tight transition-colors",
          !heard && "text-muted-foreground/40",
          inTune && "text-tune-in",
        )}
      >
        {heard?.note ?? "–"}
      </output>
      <div className="relative h-12 w-full">
        <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-surface-2" />
        <span className="absolute top-1 bottom-1 left-1/2 w-1 -translate-x-1/2 rounded-full bg-foreground/40" />
        <span
          ref={needle}
          className={cn(
            "absolute top-1/2 left-1/2 size-9 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[left,background-color,opacity] duration-100",
            inTune ? "bg-tune-in" : "bg-sun",
            !heard && "opacity-30",
          )}
        />
      </div>
      <span className="h-5 text-muted-foreground text-sm tabular-nums">
        {heard &&
          (heard.cents > 0 ? `+${heard.cents}` : `${heard.cents}`).replace(
            "-",
            "−",
          )}
      </span>
    </div>
  );
}
