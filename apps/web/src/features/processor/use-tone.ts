"use client";

import { RIG_PRESETS, rigPreset } from "@chordtune/audio";
import { useLocale } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";

import { presetTone, sameSound, type Tone } from "./tone";
import { type ToneHistory, toneNow } from "./tone-history";
import { toneStore, wakeTone } from "./tone-store";

const first = toneStore.get();
const initial = () => first;

export function useToneHistory(): ToneHistory {
  useEffect(wakeTone, []);
  return useSyncExternalStore(toneStore.subscribe, toneStore.get, initial);
}

export function useTone(): Tone {
  return toneNow(useToneHistory());
}

export function useToneName(tone: Tone): string {
  const locale = useLocale();
  return (
    tone.name ?? (rigPreset(tone.presetId ?? "") ?? RIG_PRESETS[0]).name[locale]
  );
}

/** Has a knob been touched since the preset was chosen. */
export function isTouched(tone: Tone): boolean {
  const preset = rigPreset(tone.presetId ?? "");
  return Boolean(
    preset && !tone.name && !sameSound(presetTone(preset).rig, tone.rig),
  );
}
