import { fftMagnitudes, type FxSlot, RigEngine } from "@chordtune/audio";

const RATE = 48000;
const LENGTH = 8192;
/** Quiet enough to stay away from the limiter. */
const TAP = 0.01;
const POINTS = 90;
export const LOWEST_HZ = 40;
export const HIGHEST_HZ = 16000;

/** Where a frequency stands on the drawing, 0…1. */
export const hzPosition = (hz: number) =>
  Math.log(hz / LOWEST_HZ) / Math.log(HIGHEST_HZ / LOWEST_HZ);

/** What a device does to each frequency, dB: measured on the real engine, not drawn by eye. */
export function frequencyResponse(slot: FxSlot): { at: number; db: number }[] {
  const engine = new RigEngine(RATE, {
    version: 1,
    tempo: 120,
    chain: [{ ...slot, enabled: true }],
  });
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
