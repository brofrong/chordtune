/** Signals and shortcuts for the effect tests. */
import { RigEngine, type RigEngineOptions } from "./dsp/engine";
import { createRig, type FxSlot } from "./rig";

export const RATE = 48000;

export function sine(
  hz: number,
  amplitude: number,
  length = 65536,
): Float32Array<ArrayBuffer> {
  return Float32Array.from(
    { length },
    (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / RATE),
  );
}

export function click(length: number, at = 0): Float32Array<ArrayBuffer> {
  const out = new Float32Array(length);
  out[at] = 1;
  return out;
}

/** Plays a signal through an engine in worklet-sized blocks, with something to do in between. */
export function play(
  engine: RigEngine,
  input: Float32Array,
  between?: (block: number) => void,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const left = new Float32Array(input.length);
  const right = new Float32Array(input.length);
  for (let from = 0, block = 0; from < input.length; from += 128, block++) {
    between?.(block);
    engine.process(
      input.subarray(from, from + 128),
      null,
      left.subarray(from, from + 128),
      right.subarray(from, from + 128),
    );
  }
  return [left, right];
}

export function through(
  slots: readonly FxSlot[],
  input: Float32Array,
  options?: RigEngineOptions,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  return play(new RigEngine(RATE, createRig(slots), options), input);
}

/** Largest change of slope, which is what an ear hears as a click. */
export function roughness(samples: Float32Array): number {
  let most = 0;
  for (let i = 2; i < samples.length; i++) {
    most = Math.max(
      most,
      Math.abs(samples[i] - 2 * samples[i - 1] + samples[i - 2]),
    );
  }
  return most;
}
