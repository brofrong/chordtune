"use client";

import {
  type AnalyzerSettings,
  DEFAULT_A4_HZ,
  findTuning,
  hearingRange,
  type InstrumentId,
  INSTRUMENTS,
  type Tuning,
} from "@chordtune/audio";
import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "chordtune.tuner.settings";

export const A4_MIN = 430;
export const A4_MAX = 450;

export const OWN_TUNING_ID = "own";
export const OWN_STRINGS_MIN = 3;
export const OWN_STRINGS_MAX = 8;
export const OWN_NOTE_MIN = 21;
export const OWN_NOTE_MAX = 81;

export type TunerSettings = {
  instrument: InstrumentId;
  /** A tuning of the instrument, or OWN_TUNING_ID. */
  tuningId: string;
  /** The player's own strings for each instrument, MIDI notes in the order of the neck. */
  own: Partial<Record<InstrumentId, readonly number[]>>;
  a4: number;
  /** A tap on a peg also sounds the note while the microphone is on. */
  tone: boolean;
  debug: boolean;
};

export const DEFAULT_SETTINGS: TunerSettings = {
  instrument: "guitar",
  tuningId: "standard",
  own: {},
  a4: DEFAULT_A4_HZ,
  tone: false,
  debug: false,
};

export function resolveTuning({
  instrument,
  tuningId,
  own,
}: Pick<TunerSettings, "instrument" | "tuningId" | "own">): Tuning {
  const strings = own[instrument];
  return tuningId === OWN_TUNING_ID && strings
    ? { id: OWN_TUNING_ID, instrument, strings }
    : findTuning(instrument, tuningId);
}

export function analyzerSettings(
  tuning: Tuning,
  { a4, debug }: Pick<TunerSettings, "a4" | "debug">,
): AnalyzerSettings {
  return { a4, debug, ...hearingRange(tuning, a4) };
}

function sanitizeOwn(value: unknown): TunerSettings["own"] {
  if (typeof value !== "object" || value == null) {
    return {};
  }
  const own: TunerSettings["own"] = {};
  for (const { id } of INSTRUMENTS) {
    const strings: unknown = (value as Record<string, unknown>)[id];
    if (
      Array.isArray(strings) &&
      strings.length >= OWN_STRINGS_MIN &&
      strings.length <= OWN_STRINGS_MAX &&
      strings.every(
        (midi) =>
          Number.isInteger(midi) &&
          midi >= OWN_NOTE_MIN &&
          midi <= OWN_NOTE_MAX,
      )
    ) {
      own[id] = strings as number[];
    }
  }
  return own;
}

export function sanitizeSettings(value: unknown): TunerSettings {
  if (typeof value !== "object" || value == null) {
    return DEFAULT_SETTINGS;
  }
  const raw = value as Partial<TunerSettings>;
  const instrument = INSTRUMENTS.some((item) => item.id === raw.instrument)
    ? (raw.instrument as InstrumentId)
    : DEFAULT_SETTINGS.instrument;
  const a4 =
    typeof raw.a4 === "number" && raw.a4 >= A4_MIN && raw.a4 <= A4_MAX
      ? raw.a4
      : DEFAULT_SETTINGS.a4;
  const own = sanitizeOwn(raw.own);
  return {
    instrument,
    tuningId: resolveTuning({
      instrument,
      tuningId: String(raw.tuningId),
      own,
    }).id,
    own,
    a4,
    tone: raw.tone === true,
    debug: raw.debug === true,
  };
}

/** Starts from defaults so the prerendered HTML matches, then loads the saved choice. */
export function useTunerSettings() {
  const [settings, setSettings] = useState<TunerSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        setSettings(sanitizeSettings(JSON.parse(saved)));
      }
    } catch {
      // ignore unreadable storage
    }
  }, []);

  const update = useCallback((patch: Partial<TunerSettings>) => {
    setSettings((current) => {
      const next = sanitizeSettings({ ...current, ...patch });
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // storage can be unavailable in private mode
      }
      return next;
    });
  }, []);

  return [settings, update] as const;
}
