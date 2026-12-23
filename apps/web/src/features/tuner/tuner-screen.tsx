"use client";

import { ArrowDown, ArrowUp, Check } from "lucide-react";
import {
  AnimatePresence,
  motion,
  MotionConfig,
  type MotionValue,
  useTransform,
} from "motion/react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { DebugPanel } from "./debug-panel";
import { MicButton } from "./mic-button";
import { analyzerSettings, resolveTuning, useTunerSettings } from "./settings";
import { StringRow } from "./string-row";
import { TunerGauge } from "./tuner-gauge";
import { TunerSettingsSheet } from "./tuner-settings-sheet";
import { type ReadingView, useTunerReading } from "./use-tuner-reading";
import { useTunerSession } from "./use-tuner-session";

export function TunerScreen() {
  const t = useTranslations("tuner");
  const [settings, updateSettings] = useTunerSettings();
  const tuning = resolveTuning(settings);
  const tuningKey = `${tuning.instrument}/${tuning.id}`;
  // Keyed by tuning so switching tunings drops the lock without an effect.
  const [lock, setLock] = useState<{ key: string; index: number | null }>({
    key: tuningKey,
    index: null,
  });
  const lockedIndex = lock.key === tuningKey ? lock.index : null;

  const session = useTunerSession(analyzerSettings(settings));
  const reading = useTunerReading(
    session.store,
    tuning,
    lockedIndex,
    settings.a4,
  );
  const listening = session.status === "listening";
  const active = listening && !reading.view.stale;

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto flex w-full max-w-xl low:max-w-4xl flex-1 flex-col gap-6 px-4 py-3 md:pt-4 low:py-1">
        <h1 className="sr-only">{t("title")}</h1>
        {/* Capped, so on a tall screen the parts stay together instead of drifting apart. A phone on
            its side has the dial on the left and the controls on the right. */}
        <div className="my-auto flex low:grid max-h-[46rem] w-full flex-1 low:grid-cols-2 flex-col items-center low:justify-items-center justify-evenly gap-4 low:gap-x-10">
          <div className="low:row-span-2 flex w-full flex-col items-center">
            <TunerGauge
              cents={reading.cents}
              zone={active ? reading.view.zone : null}
              active={active}
            />
            <NoteName
              view={reading.view}
              active={active}
              listening={listening}
            />
            <Readout
              view={reading.view}
              cents={reading.cents}
              frequency={reading.frequency}
              active={active}
              error={session.error && t(`errors.${session.error}`)}
              hint={listening ? t("pluck") : t("idle")}
            />
          </div>

          <div className="flex w-full flex-col items-center gap-4 md:gap-5">
            {tuning.strings.length > 0 && (
              <StringRow
                tuning={tuning}
                a4={settings.a4}
                activeIndex={active ? reading.view.targetIndex : null}
                lockedIndex={lockedIndex}
                tuned={reading.tuned}
                onLock={(index) => setLock({ key: tuningKey, index })}
              />
            )}
            <div className="flex max-w-full items-center gap-2">
              {tuning.strings.length > 0 && (
                <button
                  type="button"
                  aria-pressed={lockedIndex == null}
                  onClick={() => setLock({ key: tuningKey, index: null })}
                  className={cn(
                    "h-9 shrink-0 rounded-full border px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
                    lockedIndex == null
                      ? "border-chord/50 text-chord"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("auto")}
                </button>
              )}
              <TunerSettingsSheet
                settings={settings}
                onChange={updateSettings}
              />
            </div>
          </div>

          <MicButton
            status={session.status}
            level={reading.level}
            onStart={() => void session.start()}
            onStop={session.stop}
          />
        </div>

        {settings.debug && <DebugPanel store={session.store} />}
      </div>
    </MotionConfig>
  );
}

function NoteName({
  view,
  active,
  listening,
}: {
  view: ReadingView;
  active: boolean;
  listening: boolean;
}) {
  const shown = listening && view.noteName != null;
  return (
    <div
      className={cn(
        "short:-mt-6 md:-mt-4 low:-mt-10 relative -translate-x-[0.015em] font-semibold text-9xl short:text-[7rem] leading-[0.8] tracking-[-0.03em] transition-opacity duration-300 md:text-[9rem] low:text-8xl",
        !active && "opacity-35",
        !shown && "translate-x-0 font-extralight tracking-normal",
      )}
    >
      {shown ? view.noteName : "–"}
      {shown && (
        // Out of the flow, so the note itself stays under the centre of the arc.
        <span className="absolute top-0 left-full pl-2 font-medium text-3xl text-muted-foreground leading-none tracking-normal">
          {view.octave}
        </span>
      )}
    </div>
  );
}

function Readout({
  view,
  cents,
  frequency,
  active,
  error,
  hint,
}: {
  view: ReadingView;
  cents: MotionValue<number>;
  frequency: MotionValue<number>;
  active: boolean;
  error: string | null;
  hint: string;
}) {
  const t = useTranslations("tuner");
  const centsText = useTransform(cents, (value) => {
    const rounded = Math.round(value);
    return rounded > 0 ? `+${rounded}` : `${rounded}`.replace("-", "−");
  });
  const hzText = useTransform(frequency, (value) => value.toFixed(1));
  const detected =
    view.noteName == null ? null : `${view.noteName}${view.octave}`;
  const showTarget = view.targetLabel != null && view.targetLabel !== detected;
  const inTune = view.zone === "in";
  const zoneIcon = view.zone === "near" ? "text-tune-near" : "text-tune-off";

  return (
    <div className="mt-5 low:mt-3 flex min-h-16 flex-col items-center gap-2 text-center">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={!active ? "hint" : inTune ? "in" : view.direction}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.12 }}
        >
          {!active ? (
            <p
              role={error ? "alert" : undefined}
              className={cn(
                "max-w-xs text-balance text-sm",
                error ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {error ?? hint}
            </p>
          ) : inTune ? (
            <Advice className="bg-tune-in text-background">
              <Check className="size-4" strokeWidth={3} />
              {t("inTune")}
            </Advice>
          ) : (
            <Advice className="bg-surface-2">
              {view.direction === "up" ? (
                <ArrowUp className={cn("size-4", zoneIcon)} />
              ) : (
                <ArrowDown className={cn("size-4", zoneIcon)} />
              )}
              {t(view.direction === "up" ? "tuneUp" : "tuneDown")}
              <span className="min-w-[4ch] text-right tabular-nums">
                <motion.span>{centsText}</motion.span> {t("centsUnit")}
              </span>
            </Advice>
          )}
        </motion.div>
      </AnimatePresence>
      {active && (
        <p className="flex gap-2 text-muted-foreground text-sm tabular-nums">
          {inTune && (
            <>
              <span>
                <motion.span>{centsText}</motion.span> {t("centsUnit")}
              </span>
              <span aria-hidden>·</span>
            </>
          )}
          <span>
            <motion.span>{hzText}</motion.span> {t("hzUnit")}
          </span>
          {showTarget && (
            <>
              <span aria-hidden>·</span>
              <span>{t("target", { note: view.targetLabel ?? "" })}</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}

function Advice({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex h-9 items-center gap-2 rounded-full px-4 font-semibold text-[15px]",
        className,
      )}
    >
      {children}
    </div>
  );
}
