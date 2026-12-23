"use client";

import { midiToHz, midiToNoteName, type Tuning } from "@chordtune/audio";
import { playReferenceTone } from "@chordtune/audio/browser";
import { Check, Lock } from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

/** More strings than this go in two rows, so the buttons stay big enough for a finger. */
const MAX_PER_ROW = 6;

export function StringRow({
  tuning,
  a4,
  activeIndex,
  lockedIndex,
  tuned,
  onLock,
}: {
  tuning: Tuning;
  a4: number;
  activeIndex: number | null;
  lockedIndex: number | null;
  tuned: ReadonlySet<number>;
  onLock: (index: number | null) => void;
}) {
  const t = useTranslations("tuner");

  const count = tuning.strings.length;
  const columns = count > MAX_PER_ROW ? Math.ceil(count / 2) : count;

  return (
    <div
      className="grid w-full justify-center gap-1.5 [--string:3.25rem] md:gap-3.5 md:[--string:4rem]"
      style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, var(--string)))`,
      }}
    >
      {tuning.strings.map((midi, index) => {
        const { name, octave } = midiToNoteName(midi);
        const active = activeIndex === index;
        const locked = lockedIndex === index;
        const isTuned = tuned.has(index);
        return (
          <motion.button
            // Index as key: strings are positional and can repeat a note
            key={index}
            type="button"
            whileTap={{ scale: 0.92 }}
            aria-pressed={locked}
            aria-label={t("playTone", { note: `${name}${octave}` })}
            onClick={() => {
              onLock(locked ? null : index);
              if (!locked) {
                void playReferenceTone(midiToHz(midi, a4));
              }
            }}
            className={cn(
              "relative flex aspect-square w-full items-center justify-center rounded-full border-[1.5px] font-semibold text-base outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring min-[360px]:text-lg md:text-xl",
              active
                ? "border-transparent bg-primary text-primary-foreground"
                : cn(
                    "bg-surface text-foreground hover:bg-surface-2",
                    isTuned ? "border-tune-in" : "border-border",
                  ),
              locked &&
                "outline-2 outline-chord outline-solid outline-offset-2",
            )}
          >
            {/* Trimmed to the capitals so the note itself, not its line box, sits in the middle. */}
            <span className="block leading-none [text-box:trim-both_cap_alphabetic]">
              {name}
              <span
                className={cn(
                  "font-normal text-[10px] md:text-xs",
                  !active && "text-muted-foreground",
                )}
              >
                {octave}
              </span>
            </span>
            {locked && (
              <span className="-top-1.5 -left-1.5 absolute grid size-5 place-items-center rounded-full bg-chord text-background">
                <Lock className="size-3" strokeWidth={2.5} />
              </span>
            )}
            {isTuned && (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                className="-top-1 -right-1 absolute grid size-5 place-items-center rounded-full bg-tune-in text-background"
              >
                <Check className="size-3" strokeWidth={3} />
              </motion.span>
            )}
          </motion.button>
        );
      })}
    </div>
  );
}
