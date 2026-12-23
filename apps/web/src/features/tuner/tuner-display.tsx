"use client";

import { midiToNoteName } from "@chordtune/audio";
import type { TunerErrorCode } from "@chordtune/audio/browser";
import { ArrowDown, ArrowUp, Check, Loader2, Mic } from "lucide-react";
import { motion, type MotionValue, useTransform } from "motion/react";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { noteLabel, stringNumber } from "./reading";
import { TUNED_AFTER_MS } from "./tuned-tracker";
import { TunerGauge } from "./tuner-gauge";
import type { ReadingView, TunerReading } from "./use-tuner-reading";
import type { TunerStatus } from "./use-tuner-session";

const ZONE_TEXT = {
  in: "text-tune-in",
  near: "text-tune-near",
  off: "text-tune-off",
} as const;

type FaceProps = {
  view: ReadingView;
  reading: TunerReading;
  /** What to do once this string is done, instead of the numbers. */
  onward: string | null;
  strings: readonly number[];
  inverted?: boolean;
};

/**
 * The part to read from across the room: the note, how far off it is, which way to turn. While a
 * string sits in tune green spreads over it from the marker, and covers it when it is done.
 */
export function TunerDisplay({
  status,
  error,
  reading,
  strings,
  lockedIndex,
  nextIndex,
  onStart,
  className,
}: {
  status: TunerStatus;
  error: TunerErrorCode | null;
  reading: TunerReading;
  strings: readonly number[];
  lockedIndex: number | null;
  /** The string to go on with; null when every string is tuned. */
  nextIndex: number | null;
  onStart: () => void;
  className?: string;
}) {
  const t = useTranslations("tuner");
  const count = strings.length;
  const { view, tuned } = reading;
  const listening = status === "listening";
  const shown = listening ? view : null;
  const done = shown?.stringIndex != null && tuned.has(shown.stringIndex);

  let onward: string | null = null;
  if (shown && done && shown.holding) {
    const nextMidi = nextIndex == null ? null : strings[nextIndex];
    onward =
      nextIndex == null || nextMidi == null
        ? t("allTuned")
        : t("next", {
            number: stringNumber(nextIndex, count),
            note: midiToNoteName(nextMidi).name,
          });
  }

  return (
    <section
      className={cn(
        "relative isolate flex overflow-hidden rounded-3xl bg-surface",
        className,
      )}
    >
      {shown ? (
        <>
          <Face
            view={shown}
            reading={reading}
            onward={onward}
            strings={strings}
          />
          <div
            aria-hidden
            className={cn(
              "absolute inset-0 flex bg-tune-in motion-reduce:transition-none",
              shown.holding
                ? "transition-[clip-path] ease-in [clip-path:circle(120%_at_50%_62%)]"
                : "transition-[clip-path] duration-200 ease-out [clip-path:circle(0%_at_50%_62%)]",
            )}
            style={
              shown.holding
                ? { transitionDuration: `${TUNED_AFTER_MS}ms` }
                : undefined
            }
          >
            <Face
              view={shown}
              reading={reading}
              onward={onward}
              strings={strings}
              inverted
            />
          </div>
          <p role="status" className="sr-only">
            {done ? `${noteLabel(shown.midi)}: ${t("inTune")}` : ""}
          </p>
        </>
      ) : (
        <div className="m-auto flex max-w-sm flex-col items-center gap-5 p-6 text-center">
          {listening ? (
            <>
              <Ear level={reading.level} />
              <p className="text-balance font-semibold text-2xl tracking-tight md:text-3xl">
                {lockedIndex == null
                  ? t(count > 0 ? "pluck" : "play")
                  : t("pluckOne", { number: stringNumber(lockedIndex, count) })}
              </p>
            </>
          ) : (
            <>
              {error && (
                <div role="alert" className="flex flex-col gap-1.5">
                  <p className="text-balance font-semibold text-xl tracking-tight">
                    {t(`errors.${error}`)}
                  </p>
                  <p className="text-balance text-muted-foreground text-sm">
                    {t(`remedies.${error}`)}
                  </p>
                </div>
              )}
              {error !== "unsupported" && (
                <Button
                  size="lg"
                  onClick={onStart}
                  disabled={status === "starting"}
                  className="h-14 px-7 text-lg"
                >
                  {status === "starting" ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <Mic className="size-5" />
                  )}
                  {t(error ? "retry" : "start")}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

function Face({ view, reading, onward, strings, inverted = false }: FaceProps) {
  const t = useTranslations("tuner");
  const locale = useLocale();
  const { name, octave } = midiToNoteName(view.midi);
  const amount = useTransform(reading.cents, (cents) =>
    String(Math.max(1, Math.round(Math.abs(cents)))),
  );
  const hz = useTransform(reading.frequency, (value) =>
    value.toLocaleString(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }),
  );
  const inTune = view.zone === "in";
  const Arrow = view.direction === "up" ? ArrowUp : ArrowDown;

  return (
    <div
      className={cn(
        "flex w-full flex-col items-center justify-evenly px-5 py-4 transition-opacity duration-500 md:px-10",
        inverted && "text-background",
        !view.live && !view.holding && "opacity-60",
      )}
    >
      <div className="relative font-semibold text-[clamp(5rem,21dvh,11rem)] md:text-[clamp(5rem,32dvh,19rem)] leading-[0.82] tracking-[-0.03em]">
        {name}
        {/* Out of the flow, so the note itself stays under the ring. */}
        <span
          className={cn(
            "absolute top-0 left-full pl-2 font-medium text-3xl leading-none tracking-normal md:text-4xl",
            !inverted && "text-muted-foreground",
          )}
        >
          {octave}
        </span>
      </div>

      <TunerGauge
        cents={reading.cents}
        zone={view.zone}
        live={view.live}
        inverted={inverted}
      />

      <div className="flex flex-col items-center gap-1.5 text-center">
        <div
          className={cn(
            "flex items-center gap-2.5 font-semibold text-[clamp(1.75rem,5dvh,2.625rem)] md:text-[clamp(1.75rem,7dvh,3.75rem)] leading-none tracking-tight",
            !inverted && ZONE_TEXT[view.zone],
          )}
        >
          {inTune ? (
            <>
              <motion.span
                key={String(view.holding)}
                initial={{ scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={spring.pop}
              >
                <Check className="size-[1em]" strokeWidth={3.2} />
              </motion.span>
              {t("inTune")}
            </>
          ) : (
            <>
              <Arrow className="size-[1em]" strokeWidth={3} />
              {t(view.direction === "up" ? "tuneUp" : "tuneDown")}
              {view.heardMidi == null && (
                <motion.span className="min-w-[2ch] text-left tabular-nums">
                  {amount}
                </motion.span>
              )}
            </>
          )}
        </div>
        <p
          className={cn(
            "flex min-h-6 items-center gap-2 text-sm tabular-nums md:text-base",
            onward && "font-semibold text-base md:text-lg",
            !inverted && !onward && "text-muted-foreground",
          )}
        >
          {onward ?? (
            <>
              {view.stringIndex != null && (
                <>
                  {t("string", {
                    number: stringNumber(view.stringIndex, strings.length),
                  })}
                  <span aria-hidden>·</span>
                </>
              )}
              <span>
                <motion.span>{hz}</motion.span> {t("hzUnit")}
              </span>
              {view.heardMidi != null && (
                <>
                  <span aria-hidden>·</span>
                  {t("heard", { note: noteLabel(view.heardMidi) })}
                </>
              )}
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Shows that the microphone hears the room. */
function Ear({ level }: { level: MotionValue<number> }) {
  const scale = useTransform(level, [0, 1], [1, 1.9]);
  return (
    <span className="relative grid size-16 place-items-center">
      <motion.span
        aria-hidden
        className="absolute inset-0 rounded-full bg-primary/30"
        style={{ scale }}
      />
      <span className="relative grid size-16 place-items-center rounded-full bg-primary text-primary-foreground">
        <Mic className="size-7" />
      </span>
    </span>
  );
}
