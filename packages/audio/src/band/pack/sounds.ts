import type { PackName } from "../packs.generated";
import type { SoundId } from "../sounds";
import { type PackInstrumentOptions, ROCK_KIT } from "./pack";

type PackSound = PackInstrumentOptions & { pack: PackName };

/** Drums of the percussion map that the kits leave out, and what stands in for them. */
const DRUM_STAND_INS: Record<number, number> = {
  58: 54,
  60: 63,
  61: 64,
  65: 50,
  66: 47,
  67: 56,
  68: 56,
  71: 56,
  72: 56,
  73: 69,
  74: 69,
  77: 76,
  78: 63,
  79: 64,
  80: 53,
  81: 53,
};
const IN_ROCK_KIT = new Set([35, 36, 38, 40, 41, 43, 45, 47, 48, 50]);

const drum = (midi: number) => DRUM_STAND_INS[midi] ?? midi;
const rockDrum = (midi: number) => {
  const key = drum(midi);
  return IN_ROCK_KIT.has(key) ? key + ROCK_KIT : key;
};

/** Sounds that are recordings. Leads and pads are made on the spot. */
export const PACK_SOUNDS: Partial<Record<SoundId, PackSound>> = {
  guitar: { pack: "guitar" },
  electric: { pack: "electric" },
  bass: { pack: "bass" },
  "bass-pick": { pack: "bass-pick" },
  "bass-synth": { pack: "bass-synth", sustained: true },
  contrabass: { pack: "contrabass" },
  drums: { pack: "drums", key: drum, wobble: 0.12 },
  "drums-rock": { pack: "drums", key: rockDrum, wobble: 0.12 },
  piano: { pack: "piano" },
  epiano: { pack: "epiano" },
  clavinet: { pack: "clavinet" },
  mallets: { pack: "mallets" },
  plucked: { pack: "plucked" },
  organ: { pack: "organ", sustained: true },
  accordion: { pack: "accordion", sustained: true },
  harmonica: { pack: "harmonica", sustained: true },
  strings: { pack: "strings", sustained: true },
  voice: { pack: "voice", sustained: true },
  brass: { pack: "brass", sustained: true },
  reed: { pack: "reed", sustained: true },
  flute: { pack: "flute", sustained: true },
};
