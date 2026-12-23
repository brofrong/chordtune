"use client";

import type { Shape } from "@chordtune/chord-sheet";
import {
  ChevronDown,
  ChevronUp,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import type { SongSound } from "@/features/rhythm/playback";
import { cn } from "@/lib/utils";

import { ChordCard } from "./chord-card";
import { chordVariants } from "./chord-variants";

/** The panel shows at most this many of the song's chords; a huge song still renders fast. */
export const MAX_PANEL_CHORDS = 64;

export type ChordBrowser = {
  chords: string[];
  variants: (chord: string) => Shape[];
  index: (chord: string) => number;
  setIndex: (chord: string, index: number) => void;
  /** The chord as the song spells it (`Hm`), not the normalised key used everywhere else. */
  label: (chord: string) => string;
};

/** Every chord's shapes and which one is shown, shared by the panel and the popover. */
export function useChordBrowser(
  chords: string[],
  sound: SongSound,
  spellings: Map<string, string>,
): ChordBrowser {
  const [shown, setShown] = useState<Record<string, number>>({});
  const { strings } = sound.tuning;
  const { voicings } = sound;
  // A chord's variants are searched only once it is actually shown (a card or a popover),
  // not for every chord in the song up front — a search is too slow to run thousands of times
  // eagerly, including on the server for the song page's first render.
  const cache = useRef(new Map<string, Shape[]>());
  const deps = useRef({ strings, voicings });
  if (deps.current.strings !== strings || deps.current.voicings !== voicings) {
    cache.current = new Map();
    deps.current = { strings, voicings };
  }

  return {
    chords: chords.slice(0, MAX_PANEL_CHORDS),
    variants: (chord) => {
      const found = cache.current.get(chord);
      if (found) {
        return found;
      }
      const computed = chordVariants(chord, strings, voicings[chord]);
      cache.current.set(chord, computed);
      return computed;
    },
    index: (chord) => shown[chord] ?? 0,
    setIndex: (chord, index) =>
      setShown((current) => ({ ...current, [chord]: index })),
    label: (chord) => spellings.get(chord) ?? chord,
  };
}

function ChordsTitle({ count }: { count: number }) {
  const t = useTranslations("chords");
  return (
    <SectionTitle className="shrink-0 justify-start gap-2" note={count}>
      {t("title")}
    </SectionTitle>
  );
}

type PanelProps = {
  browser: ChordBrowser;
  onPlay: (shape: Shape) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Wide screens: a column of chords to the right of the song that stays in view. */
export function ChordSidebar({
  browser,
  onPlay,
  open,
  onOpenChange,
}: PanelProps) {
  const t = useTranslations("chords");
  if (browser.chords.length === 0) {
    return null;
  }
  return (
    <aside className="sticky top-20 hidden shrink-0 self-start pt-1 lg:block">
      {open ? (
        <div className="flex w-[330px] flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <ChordsTitle count={browser.chords.length} />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("hide")}
              onClick={() => onOpenChange(false)}
            >
              <PanelRightClose />
            </Button>
          </div>
          <div className="grid max-h-[calc(100dvh-8.5rem)] grid-cols-3 gap-2 overflow-y-auto rounded-2xl pb-2 [scrollbar-width:none]">
            {browser.chords.map((chord) => (
              <ChordCard
                key={chord}
                chord={chord}
                browser={browser}
                onPlay={onPlay}
                size="sm"
              />
            ))}
          </div>
        </div>
      ) : (
        <button
          type="button"
          aria-label={t("show")}
          onClick={() => onOpenChange(true)}
          className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface px-2.5 py-3.5 font-medium text-muted-foreground text-sm transition-colors hover:text-foreground"
        >
          <PanelRightOpen className="size-4" />
          <span className="[writing-mode:vertical-rl]">{t("title")}</span>
        </button>
      )}
    </aside>
  );
}

/** Phones: a strip of chord cards under the title that scrolls sideways or folds into names. */
export function ChordStrip({
  browser,
  onPlay,
  open,
  onOpenChange,
  className,
}: PanelProps & {
  className?: string;
}) {
  const t = useTranslations("chords");
  if (browser.chords.length === 0) {
    return null;
  }
  return (
    <section className={cn("flex flex-col gap-2.5", className)}>
      <div className="relative flex min-h-9 items-center gap-3">
        <ChordsTitle count={browser.chords.length} />
        {!open && (
          <span className="min-w-0 truncate font-semibold text-chord">
            {browser.chords.map(browser.label).join(" ")}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-expanded={open}
          aria-label={open ? t("hide") : t("show")}
          onClick={() => onOpenChange(!open)}
          // A tap anywhere on the row folds it
          className="-mr-2 static ml-auto text-muted-foreground aria-expanded:bg-transparent before:absolute before:inset-0 active:not-aria-[haspopup]:translate-y-0"
        >
          {open ? <ChevronUp /> : <ChevronDown />}
        </Button>
      </div>
      {open && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {browser.chords.map((chord) => (
            <ChordCard
              key={chord}
              chord={chord}
              browser={browser}
              onPlay={onPlay}
              size="sm"
            />
          ))}
        </div>
      )}
    </section>
  );
}
