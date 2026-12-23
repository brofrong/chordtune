"use client";

import { midiToHz } from "@chordtune/audio";
import { playReferenceTone } from "@chordtune/audio/browser";
import { MicOff, X } from "lucide-react";
import { MotionConfig } from "motion/react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { DebugPanel } from "./debug-panel";
import { Headstock } from "./headstock";
import { nextString, stringNumber } from "./reading";
import { analyzerSettings, resolveTuning, useTunerSettings } from "./settings";
import { TunerDisplay } from "./tuner-display";
import { TunerSettingsSheet } from "./tuner-settings-sheet";
import { useTunerReading } from "./use-tuner-reading";
import { useTunerSession } from "./use-tuner-session";

/** The reference tone is louder than any string for about this long. */
const TONE_MS = 1700;

export function TunerScreen() {
  const t = useTranslations("tuner");
  const [settings, updateSettings] = useTunerSettings();
  const { instrument, tuningId, own, a4 } = settings;
  const tuning = useMemo(
    () => resolveTuning({ instrument, tuningId, own }),
    [instrument, tuningId, own],
  );
  // Tied to the tuning, so another one drops the lock without an effect.
  const [lock, setLock] = useState({ tuning, index: -1 });
  const lockedIndex =
    lock.tuning === tuning && lock.index >= 0 ? lock.index : null;

  const session = useTunerSession(analyzerSettings(tuning, settings));
  const reading = useTunerReading(session.store, tuning, lockedIndex, a4);
  const listening = session.status === "listening";
  const count = tuning.strings.length;
  const { view, tuned } = reading;

  const nextIndex = nextString(tuned, view?.stringIndex ?? null, count);
  // The next peg calls once the string at hand is done.
  const calls =
    listening &&
    lockedIndex == null &&
    view?.stringIndex != null &&
    view.holding &&
    tuned.has(view.stringIndex);

  const onPeg = (index: number) => {
    const midi = tuning.strings[index];
    if (midi == null) {
      return;
    }
    const chosen = listening && index !== lockedIndex;
    if (listening) {
      setLock({ tuning, index: chosen ? index : -1 });
    }
    if (!listening || (chosen && settings.tone)) {
      session.ignoreFor(TONE_MS);
      void playReferenceTone(midiToHz(midi, a4));
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 pb-1 md:justify-center md:px-8">
        <h1 className="sr-only">{t("title")}</h1>
        <div
          className={cn(
            "flex flex-1 flex-col gap-3 md:max-h-[42rem] md:gap-8 low:gap-6",
            count > 0 && "md:grid md:grid-cols-[1.2fr_1fr]",
          )}
        >
          <TunerDisplay
            status={session.status}
            error={session.error}
            reading={reading}
            strings={tuning.strings}
            lockedIndex={lockedIndex}
            nextIndex={nextIndex}
            onStart={session.start}
            className="min-h-56 flex-1"
          />
          <div className="flex min-h-0 flex-col items-center gap-3 md:justify-center md:gap-6 low:gap-2">
            {count > 0 && (
              <Headstock
                tuning={tuning}
                a4={a4}
                view={listening ? view : null}
                cents={reading.cents}
                tuned={tuned}
                nextIndex={calls ? nextIndex : null}
                lockedIndex={listening ? lockedIndex : null}
                onPeg={onPeg}
                className="h-[clamp(12rem,calc(100dvh-33.5rem),22rem)] md:h-[clamp(10rem,calc(100dvh-17rem),30rem)]"
              />
            )}
            <div className="flex max-w-full items-center justify-center gap-2">
              <TunerSettingsSheet
                settings={settings}
                tuning={tuning}
                compact={listening && lockedIndex != null}
                onChange={updateSettings}
              />
              {listening && lockedIndex != null && (
                <Button
                  variant="outline"
                  className="min-w-0 border-chord/50 text-chord"
                  aria-label={t("unlock")}
                  title={t("unlock")}
                  onClick={() => setLock({ tuning, index: -1 })}
                >
                  <span className="truncate">
                    {t("string", { number: stringNumber(lockedIndex, count) })}
                  </span>
                  <X />
                </Button>
              )}
              {listening && (
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={t("stop")}
                  title={t("stop")}
                  onClick={session.stop}
                >
                  <MicOff />
                </Button>
              )}
            </div>
          </div>
        </div>

        {settings.debug && <DebugPanel store={session.store} />}
      </div>
    </MotionConfig>
  );
}
