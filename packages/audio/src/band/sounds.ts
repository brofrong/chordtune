import type { SongPart } from "@chordtune/chord-sheet";

import { rigPreset } from "../fx/presets";
import type { Rig } from "../fx/rig";
import type { BandSong } from "./types";

/** Everything a part can sound like. Several General MIDI programs share one. */
export type SoundId =
  | "guitar"
  | "electric"
  | "bass"
  | "bass-pick"
  | "bass-synth"
  | "contrabass"
  | "drums"
  | "drums-rock"
  | "piano"
  | "epiano"
  | "clavinet"
  | "mallets"
  | "plucked"
  | "organ"
  | "accordion"
  | "harmonica"
  | "strings"
  | "voice"
  | "brass"
  | "reed"
  | "flute"
  | "lead"
  | "pad";

const OVERDRIVEN = 29;
const DISTORTED = 30;

/** First program of each run of General MIDI programs that sounds alike. */
const PROGRAMS: readonly (readonly [number, SoundId])[] = [
  [0, "piano"],
  [4, "epiano"],
  [6, "clavinet"],
  [8, "mallets"],
  [15, "plucked"],
  [16, "organ"],
  [21, "accordion"],
  [22, "harmonica"],
  [23, "accordion"],
  [24, "guitar"],
  [26, "electric"],
  [32, "contrabass"],
  [33, "bass"],
  [34, "bass-pick"],
  [35, "bass"],
  [36, "bass-pick"],
  [38, "bass-synth"],
  [40, "strings"],
  [45, "plucked"],
  [47, "mallets"],
  [48, "strings"],
  [52, "voice"],
  [55, "strings"],
  [56, "brass"],
  [64, "reed"],
  [72, "flute"],
  [80, "lead"],
  [88, "pad"],
  [104, "plucked"],
  [109, "reed"],
  [110, "strings"],
  [111, "reed"],
  [112, "mallets"],
];

export function soundOf(
  part: Pick<SongPart, "instrument" | "program">,
): SoundId {
  const { instrument, program } = part;
  const written = PROGRAMS.findLast(([first]) => first <= program)?.[1];
  switch (instrument) {
    case "drums":
      return "drums";
    case "guitar":
      return written === "electric" ? "electric" : "guitar";
    case "bass":
      return written === "contrabass" ||
        written === "bass-pick" ||
        written === "bass-synth"
        ? written
        : "bass";
    case "vocals":
      return "voice";
    case "piano":
      return program < 32 && written ? written : "piano";
    default:
      return written ?? "piano";
  }
}

/** The preset an electric part needs to sound like itself when it names none. */
export function defaultPreset(
  part: Pick<SongPart, "instrument" | "program">,
): string | null {
  if (part.instrument === "guitar" || part.instrument === "other") {
    if (part.program === OVERDRIVEN) {
      return "crunch";
    }
    if (part.program === DISTORTED) {
      return "classic-rock";
    }
  }
  return null;
}

/** The tone a part names: the player's own, a built-in one, or none when it is gone. */
export function rigOf(
  { rigs }: Pick<BandSong, "rigs">,
  preset: string | null,
): Rig | null {
  return preset === null
    ? null
    : (rigs?.[preset] ?? rigPreset(preset)?.rig ?? null);
}
