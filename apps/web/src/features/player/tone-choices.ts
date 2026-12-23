import {
  type PresetSuggestion,
  type Rig,
  type RigPreset,
  rigPreset,
  suggestPresets,
} from "@chordtune/audio";

import type { OwnTone } from "@/features/processor/own-tones";
import type { Tone } from "@/features/processor/tone";

/** A tone to put on the guitar in one tap: a preset, or one the player saved. */
export type ToneChoice =
  { id: string; preset: RigPreset } | { id: string; name: string; rig: Rig };

const MOST = 5;
const FEWEST = 3;

/** What a tone is remembered by; nothing for one that was sent or changed beyond its name. */
export const toneId = ({ ownId, name, presetId }: Tone): string | null =>
  ownId ?? (name ? null : presetId);

/** Three to five tones for a part, the best first; what the player took before is among them. */
export function toneChoices(
  suggestions: readonly PresetSuggestion[],
  own: readonly OwnTone[],
  remembered: string | null,
): ToneChoice[] {
  const presets = suggestions.map(({ preset }) => preset);
  const bass = presets[0]?.instrument === "bass";
  for (const { preset } of suggestPresets({
    artist: "",
    instrument: bass ? "bass" : "guitar",
  })) {
    if (presets.length < FEWEST && !presets.includes(preset)) {
      presets.push(preset);
    }
  }
  const choices: ToneChoice[] = presets
    .slice(0, MOST)
    .map((preset) => ({ id: preset.id, preset }));
  if (!remembered || choices.some(({ id }) => id === remembered)) {
    return choices;
  }
  const saved = own.find(({ id }) => id === remembered);
  const preset = rigPreset(remembered);
  const mine: ToneChoice | null = saved
    ? { id: saved.id, name: saved.name, rig: saved.rig }
    : preset
      ? { id: preset.id, preset }
      : null;
  return mine ? [mine, ...choices.slice(0, MOST - 1)] : choices;
}
