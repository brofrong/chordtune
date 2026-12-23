import type { FxParams } from "../modules";
import { Effect, type EffectContext } from "./effect";
import { dbToGain, Ramp, smoothing } from "./math";

const HOLD_SEC = 0.03;
const OPEN_SEC = 0.0008;
const LEVEL_FALL_SEC = 0.012;
/** The gate closes this much below where it opens, so a fading note does not flutter. */
const HYSTERESIS_DB = 6;

export class GateEffect extends Effect<"gate"> {
  open = false;
  private readonly fall: number;
  private readonly rise: number;
  private readonly hold: number;
  private closing = 0;
  private openAt = 0;
  private closeAt = 0;
  private floor = 0;
  private level = 0;
  private gain = 0;
  private held = 0;

  constructor(params: FxParams<"gate">, context: EffectContext) {
    super("gate", params, context);
    this.fall = smoothing(LEVEL_FALL_SEC, this.sampleRate);
    this.rise = smoothing(OPEN_SEC, this.sampleRate);
    this.hold = Math.round(HOLD_SEC * this.sampleRate);
  }

  protected update() {
    const { threshold, release, range } = this.knobs;
    this.openAt = dbToGain(threshold.value);
    this.closeAt = dbToGain(threshold.value - HYSTERESIS_DB);
    // `release` is the time to fall by 60 dB.
    this.closing = smoothing(release.value / 6900, this.sampleRate);
    this.floor = dbToGain(-range.value);
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    let { level, gain, held, open } = this;
    for (let i = 0; i < length; i++) {
      const peak = right
        ? Math.max(Math.abs(left[i]), Math.abs(right[i]))
        : Math.abs(left[i]);
      level = peak > level ? peak : level + (peak - level) * this.fall;
      if (level > this.openAt) {
        open = true;
        held = this.hold;
      } else if (level > this.closeAt && open) {
        held = this.hold;
      } else if (held > 0) {
        held--;
      } else {
        open = false;
      }
      gain += open
        ? (1 - gain) * this.rise
        : (this.floor - gain) * this.closing;
      left[i] *= gain;
      if (right) right[i] *= gain;
    }
    this.level = level < 1e-20 ? 0 : level;
    this.gain = gain;
    this.held = held;
    this.open = open;
  }

  reset() {
    this.level = 0;
    this.gain = 0;
    this.held = 0;
    this.open = false;
  }
}

const KNEE_DB = 8;
const TO_DB = 20 / Math.LN10;

export class CompressorEffect extends Effect<"compressor"> {
  private attack = 1;
  private release = 1;
  private slope = 0;
  private threshold = 0;
  private makeup = 1;
  private wet = 1;
  private readonly makeupRamp = new Ramp();
  private readonly wetRamp = new Ramp();
  /** Current gain reduction, dB, zero or more. */
  private reduction = 0;

  constructor(params: FxParams<"compressor">, context: EffectContext) {
    super("compressor", params, context);
  }

  protected update() {
    const { threshold, ratio, attack, release, gain, mix } = this.knobs;
    this.threshold = threshold.value;
    this.slope = 1 - 1 / ratio.value;
    this.attack = smoothing(attack.value / 1000, this.sampleRate);
    this.release = smoothing(release.value / 1000, this.sampleRate);
    this.makeup = dbToGain(gain.value);
    this.wet = mix.value / 100;
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const { slope, threshold, attack, release, makeupRamp, wetRamp } = this;
    let makeup = makeupRamp.from(this.makeup, length);
    let wet = wetRamp.from(this.wet, length);
    let { reduction } = this;
    for (let i = 0; i < length; i++) {
      const peak = right
        ? Math.max(Math.abs(left[i]), Math.abs(right[i]))
        : Math.abs(left[i]);
      const over = TO_DB * Math.log(peak + 1e-7) - threshold;
      let wanted = 0;
      if (over > KNEE_DB / 2) {
        wanted = over * slope;
      } else if (over > -KNEE_DB / 2) {
        wanted = (slope * (over + KNEE_DB / 2) ** 2) / (2 * KNEE_DB);
      }
      reduction +=
        (wanted - reduction) * (wanted > reduction ? attack : release);
      makeup += makeupRamp.step;
      wet += wetRamp.step;
      const gain = 1 - wet + wet * makeup * Math.exp(-reduction * (1 / TO_DB));
      left[i] *= gain;
      if (right) right[i] *= gain;
    }
    this.reduction = reduction < 1e-12 ? 0 : reduction;
  }

  reset() {
    this.reduction = 0;
    this.makeupRamp.reset();
    this.wetRamp.reset();
  }
}

/**
 * Keeps the peaks under a ceiling at once and without looking ahead, so it adds no delay: the
 * gain drops on the very sample that would go over and comes back slowly.
 */
export class Limiter {
  private readonly release: number;
  private gain = 1;

  constructor(sampleRate: number, releaseSec = 0.09) {
    this.release = smoothing(releaseSec, sampleRate);
  }

  /** The lowest the gain went in the block, 1 when nothing was limited. */
  run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
    ceiling: number,
  ): number {
    let { gain } = this;
    let lowest = 1;
    for (let i = 0; i < length; i++) {
      const peak = right
        ? Math.max(Math.abs(left[i]), Math.abs(right[i]))
        : Math.abs(left[i]);
      gain += (1 - gain) * this.release;
      if (peak * gain > ceiling) {
        gain = ceiling / peak;
      }
      if (gain < lowest) lowest = gain;
      // A gain of 1 leaves the samples bit for bit as they were.
      if (gain < 1) {
        left[i] *= gain;
        if (right) right[i] *= gain;
      }
    }
    this.gain = gain > 0.999999 ? 1 : gain;
    return lowest;
  }

  reset() {
    this.gain = 1;
  }
}

export class OutputEffect extends Effect<"output"> {
  private readonly limiter: Limiter;
  private level = 1;
  private readonly ramp = new Ramp();
  private ceiling = 1;

  constructor(params: FxParams<"output">, context: EffectContext) {
    super("output", params, context);
    this.limiter = new Limiter(context.sampleRate);
  }

  protected update() {
    this.level = dbToGain(this.knobs.level.value);
    this.ceiling = dbToGain(this.knobs.ceiling.value);
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    let gain = this.ramp.from(this.level, length);
    for (let i = 0; i < length; i++) {
      gain += this.ramp.step;
      left[i] *= gain;
      if (right) right[i] *= gain;
    }
    this.limiter.run(left, right, length, this.ceiling);
  }

  reset() {
    this.limiter.reset();
    this.ramp.reset();
  }
}
