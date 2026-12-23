"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { PageTitle } from "@/components/headings";
import { Segmented } from "@/components/ui/segmented";
import { useStrumPlayer } from "@/features/rhythm/use-strum-player";
import { useTunerSettings } from "@/features/tuner/settings";

import { ChordFinder } from "./chord-finder";
import { ChordSearch } from "./chord-search";
import { CHORD_INSTRUMENTS, chordInstrument } from "./identify";
import { InstrumentPicker } from "./instrument-picker";

type Mode = "identify" | "search";

/** The «Аккорды» tab: tell what chord the pressed notes are, or show every shape of a chord. */
export function ChordsScreen() {
  const t = useTranslations("chords");
  const [settings, update] = useTunerSettings();
  const [mode, setMode] = useState<Mode>("identify");
  const player = useStrumPlayer();
  const tuning = chordInstrument(settings.instrument, settings.tuningId);
  const instrument = CHORD_INSTRUMENTS.includes(settings.instrument)
    ? settings.instrument
    : "guitar";

  // Switching tabs keeps the pressed shape and the search query; only a new tuning (a new neck)
  // clears what's pressed. Comparing against a mirrored piece of state during render is the
  // documented way to reset state when a prop changes, without an extra effect or a remount.
  // (Changing the tuning already runs through InstrumentPicker's onChange below, which stops
  // whatever is ringing before updating the setting.)
  const tuningKey = `${tuning.instrument}:${tuning.id}`;
  const [resetKey, setResetKey] = useState(tuningKey);
  const [frets, setFrets] = useState<(number | null)[]>(() =>
    tuning.strings.map(() => null),
  );
  const [query, setQuery] = useState("Am");
  if (resetKey !== tuningKey) {
    setResetKey(tuningKey);
    setFrets(tuning.strings.map(() => null));
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-4 pb-6 md:gap-9 md:px-8 md:pt-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-4">
        <div className="flex w-full min-w-0 items-center justify-between gap-3 md:w-auto md:flex-1">
          <PageTitle>{t("pageTitle")}</PageTitle>
          <InstrumentPicker
            instrument={instrument}
            tuningId={tuning.id}
            onChange={(patch) => {
              player.stop();
              update(patch);
            }}
          />
        </div>
        <Segmented
          label={t("mode")}
          options={[
            { id: "identify", label: t("identify") },
            { id: "search", label: t("search") },
          ]}
          value={mode}
          onChange={(next) => {
            player.stop();
            setMode(next);
          }}
          className="w-full md:w-64"
        />
      </div>
      {mode === "identify" ? (
        <ChordFinder
          strings={tuning.strings}
          player={player}
          frets={frets}
          onFretsChange={setFrets}
        />
      ) : (
        <ChordSearch
          strings={tuning.strings}
          player={player}
          query={query}
          onQueryChange={setQuery}
        />
      )}
    </div>
  );
}
