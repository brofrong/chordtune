import type { FxSlot, FxType } from "@chordtune/audio";

/** A device's paint: `a` is the body, `b` the darker part of it. Tokens from `globals.css`. */
export type Paint = { a: string; b: string };

const cover = (n: number): Paint => ({
  a: `var(--cover-${n}-a)`,
  b: `var(--cover-${n}-b)`,
});
const deep = (n: number): Paint => ({
  a: `var(--cover-${n}-b)`,
  b: `color-mix(in oklab, var(--cover-${n}-b), var(--on-pastel) 22%)`,
});
const PEACH = 1;
const SAGE = 2;
const HONEY = 3;
const SKY = 4;
const ROSE = 5;
const LILAC = 6;

// Guitarists tell pedals by colour: green overdrive, orange distortion, blue chorus, purple flanger.
const PAINT: Record<Exclude<FxType, "amp" | "cabinet">, Paint> = {
  gate: {
    a: "color-mix(in oklab, var(--cover-2-a), var(--cover-4-a))",
    b: "color-mix(in oklab, var(--cover-2-b), var(--cover-4-b))",
  },
  compressor: cover(ROSE),
  wah: deep(SAGE),
  overdrive: cover(SAGE),
  distortion: cover(PEACH),
  fuzz: deep(PEACH),
  eq: cover(HONEY),
  chorus: cover(SKY),
  flanger: cover(LILAC),
  phaser: deep(HONEY),
  tremolo: deep(ROSE),
  delay: deep(SKY),
  reverb: deep(LILAC),
  output: cover(HONEY),
};

const AMPS: Record<FxSlot<"amp">["params"]["voice"], Paint> = {
  american: cover(SKY),
  jazz: cover(LILAC),
  chime: cover(HONEY),
  british: cover(PEACH),
  highgain: cover(ROSE),
  bass: cover(SAGE),
};

const CABS: Record<FxSlot<"cabinet">["params"]["cab"], Paint> = {
  "american-2x12": cover(SKY),
  "jazz-2x12": cover(LILAC),
  "chime-2x12": cover(HONEY),
  "british-4x12": cover(PEACH),
  "modern-4x12": cover(ROSE),
  "tweed-1x12": deep(HONEY),
  "bass-8x10": cover(SAGE),
  "bass-1x15": deep(SAGE),
  "acoustic-body": deep(HONEY),
  direct: cover(SKY),
  user: cover(LILAC),
};

export function paintOf(slot: FxSlot): Paint {
  if (slot.type === "amp") return AMPS[slot.params.voice];
  if (slot.type === "cabinet") return CABS[slot.params.cab];
  return PAINT[slot.type];
}

/** Width of the drawing; all are `ART_HEIGHT` tall. */
export const ART_HEIGHT = 112;
export function artWidth(type: FxType): number {
  switch (type) {
    case "amp":
      return 140;
    case "cabinet":
      return 104;
    case "fuzz":
      return 100;
    case "wah":
      return 62;
    default:
      return 76;
  }
}
