import type { FxParams } from "../modules";
import { Biquad } from "./biquad";
import { Effect, type EffectContext } from "./effect";
import { dbToGain, Ramp, smoothing } from "./math";

export class EqEffect extends Effect<"eq"> {
  private readonly bands: readonly Biquad[];
  /** A band at 0 dB is skipped. */
  private readonly used = [true, false, false, false, false, true];
  private level = 1;
  private readonly ramp = new Ramp();

  constructor(params: FxParams<"eq">, context: EffectContext) {
    super("eq", params, context);
    this.bands = Array.from({ length: 6 }, () => new Biquad(this.sampleRate));
  }

  protected update() {
    const k = this.knobs;
    const [lowCut, low, lowMid, highMid, high, highCut] = this.bands;
    lowCut.highpass(k.lowCut.value);
    low.lowShelf(120, k.low.value);
    lowMid.peak(k.lowMidHz.value, 0.9, k.lowMid.value);
    highMid.peak(k.highMidHz.value, 0.9, k.highMid.value);
    high.highShelf(4000, k.high.value);
    highCut.lowpass(k.highCut.value);
    this.used[1] = k.low.value !== 0;
    this.used[2] = k.lowMid.value !== 0;
    this.used[3] = k.highMid.value !== 0;
    this.used[4] = k.high.value !== 0;
    this.level = dbToGain(k.level.value);
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b];
      if (this.used[b]) {
        band.run(left, length, 0, !right);
        if (right) band.run(right, length, 1);
      } else {
        band.reset();
      }
    }
    let gain = this.ramp.from(this.level, length);
    for (let i = 0; i < length; i++) {
      gain += this.ramp.step;
      left[i] *= gain;
      if (right) right[i] *= gain;
    }
  }

  reset() {
    for (const band of this.bands) band.reset();
    this.ramp.reset();
  }
}

const HEEL_HZ = 380;
const TOE_HZ = 2300;

/** A resonant peak moved by the foot or by how hard the strings are hit. */
export class WahEffect extends Effect<"wah"> {
  private readonly attack: number;
  private readonly release: number;
  private readonly state = new Float64Array(4);
  private envelope = 0;
  private damping = 0.3;
  private wet = 1;
  private readonly slopeRamp = new Ramp();
  private readonly dampingRamp = new Ramp();
  private readonly wetRamp = new Ramp();
  private auto = true;

  constructor(params: FxParams<"wah">, context: EffectContext) {
    super("wah", params, context);
    this.attack = smoothing(0.006, this.sampleRate);
    this.release = smoothing(0.13, this.sampleRate);
    this.auto = this.choices.mode === "auto";
  }

  override setChoice(_id: string, value: string): boolean {
    this.auto = value === "auto";
    return true;
  }

  protected update() {
    this.damping = 1 / (1.2 + this.knobs.resonance.value * 0.9);
    this.wet = this.knobs.mix.value / 100;
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    let { envelope } = this;
    for (let i = 0; i < length; i++) {
      const level = right
        ? Math.max(Math.abs(left[i]), Math.abs(right[i]))
        : Math.abs(left[i]);
      envelope +=
        (level - envelope) * (level > envelope ? this.attack : this.release);
    }
    this.envelope = envelope < 1e-20 ? 0 : envelope;

    const { position, sensitivity } = this.knobs;
    let place = position.value / 100;
    if (this.auto) {
      place = place * 0.5 + (sensitivity.value / 100) ** 2 * envelope * 10;
    }
    place = Math.min(1, place);
    const hz = HEEL_HZ * (TOE_HZ / HEEL_HZ) ** place;
    const slope = Math.tan((Math.PI * hz) / this.sampleRate);
    const from = this.slopeRamp.from(slope, length);
    const damping = this.dampingRamp.from(this.damping, length);
    const wet = this.wetRamp.from(this.wet, length);
    this.filter(left, length, 0, from, damping, wet);
    if (right) this.filter(right, length, 2, from, damping, wet);
  }

  /** State-variable filter: it stays quiet while its frequency moves. */
  private filter(
    samples: Float32Array,
    length: number,
    at: number,
    g: number,
    damping: number,
    wet: number,
  ) {
    const { state, slopeRamp, dampingRamp, wetRamp } = this;
    let loud = 2.6 * Math.sqrt(damping);
    const loudStep = (2.6 * Math.sqrt(this.damping) - loud) / length;
    let band = state[at];
    let low = state[at + 1];
    for (let i = 0; i < length; i++) {
      g += slopeRamp.step;
      damping += dampingRamp.step;
      loud += loudStep;
      wet += wetRamp.step;
      const x = samples[i];
      const high = (x - (damping + g) * band - low) / (1 + g * (g + damping));
      const b = g * high + band;
      const l = g * b + low;
      band = g * high + b;
      low = g * b + l;
      samples[i] = x + ((b + l * 0.3) * loud - x) * wet;
    }
    state[at] = Math.abs(band) < 1e-20 ? 0 : band;
    state[at + 1] = Math.abs(low) < 1e-20 ? 0 : low;
  }

  reset() {
    this.state.fill(0);
    this.envelope = 0;
    this.slopeRamp.reset();
    this.dampingRamp.reset();
    this.wetRamp.reset();
  }
}
