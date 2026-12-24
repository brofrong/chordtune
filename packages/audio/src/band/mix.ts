import type { SoundId } from "./sounds";

export type MixSettings = {
  /** Brings the instrument to its usual place in a band, before the part's volume. */
  trim: number;
  /** Share of the common room, 0–1. */
  room: number;
  /** Gain between the instrument and its rig, dB: presets expect hard strums near −10 dB. */
  rigInputDb: number;
};

/** Presets are as loud as a finished guitar; in a band they stand further back. */
export const RIG_LEVEL = 0.62;

const mix = (trim: number, room: number, rigInputDb = 0): MixSettings => ({
  trim,
  room,
  rigInputDb,
});

/** Measured on plain phrases at the default volume; the whole band comes to about −15 LUFS. */
export const MIX: Record<SoundId, MixSettings> = {
  guitar: mix(1.97, 0.12),
  electric: mix(1.62, 0.12, -2.5),
  bass: mix(1.35, 0.02),
  "bass-pick": mix(1.33, 0.02),
  "bass-synth": mix(0.89, 0.02),
  contrabass: mix(1.29, 0.05),
  drums: mix(1.43, 0.1),
  "drums-rock": mix(1.43, 0.1),
  piano: mix(1.3, 0.14),
  epiano: mix(1.34, 0.14),
  clavinet: mix(0.79, 0.1),
  mallets: mix(1.12, 0.2),
  plucked: mix(1.44, 0.15),
  organ: mix(0.71, 0.15),
  accordion: mix(0.96, 0.15),
  harmonica: mix(1.19, 0.2),
  strings: mix(0.62, 0.25),
  // Leads the ear through the song, but the guitar is what one came for.
  voice: mix(1.18, 0.25),
  brass: mix(0.7, 0.18),
  reed: mix(1.45, 0.18),
  flute: mix(1.1, 0.22),
  lead: mix(1.04, 0.18),
  pad: mix(0.61, 0.25),
};

/** Volume as the ear takes it: half way is clearly quieter, not half as loud a wave. */
export function volumeGain(volume: number): number {
  return volume ** 1.7;
}
