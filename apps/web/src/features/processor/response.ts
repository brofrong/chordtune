import {
  fftMagnitudes,
  type FxSlot,
  prepareImpulse,
  RigEngine,
} from "@chordtune/audio";

import type { SoundFile } from "./file-store";

const RATE = 48000;
const LENGTH = 8192;
/** Quiet enough to stay away from the limiter. */
const TAP = 0.01;
/** A cabinet of the player's own is faded in; the tap comes after that. */
const FADED_IN = 9600;
const POINTS = 90;
export const LOWEST_HZ = 40;
export const HIGHEST_HZ = 16000;

/** Where a frequency stands on the drawing, 0…1. */
export const hzPosition = (hz: number) =>
  Math.log(hz / LOWEST_HZ) / Math.log(HIGHEST_HZ / LOWEST_HZ);

/** What a device does to each frequency, dB: measured on the real engine, not drawn by eye. */
export function frequencyResponse(
  slot: FxSlot,
  cabinet: SoundFile | null = null,
): { at: number; db: number }[] {
  const engine = new RigEngine(RATE, {
    version: 1,
    tempo: 120,
    chain: [{ ...slot, enabled: true }],
  });
  if (cabinet && slot.type === "cabinet" && slot.params.cab === "user") {
    engine.setImpulse(
      prepareImpulse(cabinet.samples, cabinet.sampleRate, RATE),
    );
    const silence = new Float32Array(FADED_IN);
    engine.process(silence, null, silence, null);
  }
  const samples = new Float32Array(LENGTH);
  samples[0] = TAP;
  engine.process(samples, null, samples, null);
  const magnitudes = fftMagnitudes(samples);
  const binHz = RATE / LENGTH;
  return Array.from({ length: POINTS }, (_, i) => {
    const at = i / (POINTS - 1);
    const bin = (LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** at) / binHz;
    const low = Math.floor(bin);
    const gain =
      magnitudes[low] + (bin - low) * (magnitudes[low + 1] - magnitudes[low]);
    return { at, db: 20 * Math.log10((gain * LENGTH) / TAP + 1e-6) };
  });
}
