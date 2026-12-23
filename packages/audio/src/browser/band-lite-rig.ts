import { cabImpulse, type CabName } from "../fx/dsp/cab-ir";
import type { Rig } from "../fx/rig";

const CURVE_POINTS = 4096;
/** Low end that would turn to mud in a clipper. */
const TIGHT_HZ = 190;

type Character = { gain: number; level: number; cab: CabName };

/**
 * A stand-in for the amp engine from the browser's own nodes: one clipper and the same cabinet.
 * It costs next to nothing, for more distorted guitars than a phone can carry and for pages
 * without AudioWorklet. Echoes and modulation are left out.
 */
export type LiteRig = {
  readonly input: AudioNode;
  readonly output: AudioNode;
  setRig(rig: Rig): void;
  reset(): void;
  dispose(): void;
};

export function createLiteRig(
  context: BaseAudioContext,
  rig: Rig,
  inputGainDb: number,
): LiteRig {
  const input = context.createGain();
  const tight = context.createBiquadFilter();
  tight.type = "highpass";
  tight.frequency.value = TIGHT_HZ;
  const push = context.createGain();
  const clip = context.createWaveShaper();
  clip.oversample = "4x";
  clip.curve = Float32Array.from({ length: CURVE_POINTS }, (_, i) => {
    const x = (2 * i) / (CURVE_POINTS - 1) - 1;
    // A tube leans to one side, which brings the even harmonics in.
    return (Math.tanh(4 * x + 0.25) - Math.tanh(0.25)) * 0.8;
  });
  const block = context.createBiquadFilter();
  block.type = "highpass";
  block.frequency.value = 40;
  const cabinet = context.createConvolver();
  cabinet.normalize = false;
  const output = context.createGain();
  input.connect(tight);
  tight.connect(push);
  push.connect(clip);
  clip.connect(block);
  block.connect(cabinet);
  cabinet.connect(output);

  let cab: CabName | null = null;
  const setRig = (next: Rig) => {
    const character = characterOf(next);
    push.gain.value = 10 ** (inputGainDb / 20) * character.gain;
    output.gain.value = character.level;
    if (character.cab !== cab) {
      cab = character.cab;
      const impulse = cabImpulse(cab, context.sampleRate);
      const buffer = context.createBuffer(
        1,
        impulse.length,
        context.sampleRate,
      );
      buffer.copyToChannel(Float32Array.from(impulse), 0);
      cabinet.buffer = buffer;
    }
  };
  setRig(rig);
  return {
    input,
    output,
    setRig,
    reset() {},
    dispose() {
      input.disconnect();
      output.disconnect();
    },
  };
}

/** How hard the chain drives the signal, from what stands in it. */
function characterOf(rig: Rig): Character {
  let push = 0;
  let cab: CabName = "american-2x12";
  for (const slot of rig.chain) {
    if (!slot.enabled) {
      continue;
    }
    if (slot.type === "amp") {
      const { voice, gain } = slot.params;
      push += voice === "highgain" ? 6 + gain : voice === "british" ? gain : 0;
    } else if (slot.type === "distortion" || slot.type === "fuzz") {
      push += 3 + slot.params.drive;
    } else if (slot.type === "overdrive") {
      push += slot.params.drive;
    } else if (slot.type === "cabinet" && slot.params.cab !== "user") {
      cab = slot.params.cab;
    }
  }
  if (push === 0) {
    return { gain: 0.35, level: 5, cab };
  }
  const hard = Math.min(push, 11);
  // More drive is more sustain, so it is louder at the same peaks.
  return { gain: 2 * 1.32 ** hard, level: 0.62 * 0.93 ** hard, cab };
}
