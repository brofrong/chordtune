import type { SoundId } from "./sounds";

export type MixSettings = {
  /** Brings the instrument to its usual place in a band, before the part's volume. */
  trim: number;
  /** Share of the common room, 0–1. */
  room: number;
  /** Gain between the instrument and its rig, dB: presets expect hard strums near −10 dB. */
  rigInputDb: number;
};

const mix = (trim: number, room: number, rigInputDb = 0): MixSettings => ({
  trim,
  room,
  rigInputDb,
});

export const MIX: Record<SoundId, MixSettings> = {
  guitar: mix(1.2, 0.12),
  electric: mix(1.2, 0.12),
  bass: mix(1.4, 0.02),
  "bass-pick": mix(1.4, 0.02),
  "bass-synth": mix(1.4, 0.02),
  contrabass: mix(1.4, 0.05),
  drums: mix(1.2, 0.1),
  piano: mix(0.8, 0.14),
  epiano: mix(0.8, 0.14),
  mallets: mix(0.8, 0.2),
  plucked: mix(0.8, 0.15),
  organ: mix(0.5, 0.15),
  accordion: mix(0.6, 0.15),
  harmonica: mix(0.7, 0.2),
  strings: mix(0.5, 0.25),
  voice: mix(0.8, 0.25),
  brass: mix(0.7, 0.18),
  reed: mix(0.7, 0.18),
  flute: mix(0.7, 0.22),
  lead: mix(0.6, 0.18),
  pad: mix(0.45, 0.25),
};
