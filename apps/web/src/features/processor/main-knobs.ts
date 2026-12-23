import type { FxType } from "@chordtune/audio";

/**
 * The knobs a phone shows at once, of the devices that have more than a row of them. The others
 * are behind «Ещё»; a wide screen has room for all.
 */
const MAIN_KNOBS: Partial<Record<FxType, readonly string[]>> = {
  compressor: ["threshold", "ratio", "gain"],
  amp: ["gain", "bass", "middle", "treble"],
  eq: ["low", "lowMid", "highMid", "high"],
  flanger: ["rate", "depth", "feedback", "mix"],
  // `tempo` takes the place of `time` when the echo follows the song.
  delay: ["time", "tempo", "feedback", "mix"],
};

export const isMainKnob = (type: FxType, id: string) =>
  MAIN_KNOBS[type]?.includes(id) ?? true;
