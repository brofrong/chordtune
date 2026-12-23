import { mulberry32 } from "../random";

/** Below this the sound passes untouched. */
const KNEE = 0.7;
/** The shaper clamps what is outside its curve, so the curve covers this much overload. */
const HEADROOM = 4;
const CURVE_POINTS = 4097;
const ROOM_SEC = 0.5;
const ROOM_DECAY_SEC = 0.065;
const ROOM_LEVEL = 0.115;

const outputs = new WeakMap<AudioContext, AudioNode>();

/** Rounds off peaks above the knee, so an accented six-string strum does not crackle. */
export function softClip(x: number): number {
  const over = Math.abs(x) - KNEE;
  if (over <= 0) {
    return x;
  }
  const room = 1 - KNEE;
  return Math.sign(x) * (KNEE + (room * over) / (room + over));
}

/** Where playback goes: a touch of a small room, then the soft limit, then the speakers. */
export function getOutput(context: AudioContext): AudioNode {
  let input = outputs.get(context);
  if (!input) {
    const limit = context.createWaveShaper();
    limit.curve = Float32Array.from({ length: CURVE_POINTS }, (_, i) =>
      softClip(((2 * i) / (CURVE_POINTS - 1) - 1) * HEADROOM),
    );
    limit.connect(context.destination);

    const sum = context.createGain();
    sum.gain.value = 1 / HEADROOM;
    sum.connect(limit);

    const room = context.createConvolver();
    room.buffer = roomBuffer(context);
    const level = context.createGain();
    level.gain.value = ROOM_LEVEL;
    room.connect(level);
    level.connect(sum);

    const dry = context.createGain();
    dry.connect(sum);
    dry.connect(room);
    input = dry;
    outputs.set(context, input);
  }
  return input;
}

/** Fading noise, darker than white and different in each ear. */
function roomBuffer(context: AudioContext): AudioBuffer {
  const length = Math.floor(context.sampleRate * ROOM_SEC);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (const channel of [0, 1]) {
    const rng = mulberry32(channel + 1);
    const samples = new Float32Array(length);
    let low = 0;
    for (let i = 0; i < length; i++) {
      low += 0.3 * (rng() * 2 - 1 - low);
      samples[i] = low * Math.exp(-i / (ROOM_DECAY_SEC * context.sampleRate));
    }
    buffer.copyToChannel(samples, channel);
  }
  return buffer;
}
