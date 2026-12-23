import type { FxParams } from "../modules";
import { DelayLine } from "./delay-line";
import { Effect, type EffectContext } from "./effect";
import { Ramp, smoothing } from "./math";

const TAU = 2 * Math.PI;
const CHORUS_MS = 9;
const CHORUS_SWING_MS = 5;

export class ChorusEffect extends Effect<"chorus"> {
  private readonly lines: readonly [DelayLine, DelayLine];
  private phase = 0;
  private dry = 1;
  private wet = 0;
  private swing = 0;
  private readonly dryRamp = new Ramp();
  private readonly wetRamp = new Ramp();
  private readonly swingRamp = new Ramp();

  constructor(params: FxParams<"chorus">, context: EffectContext) {
    super("chorus", params, context);
    const longest = ((CHORUS_MS + CHORUS_SWING_MS) / 1000) * this.sampleRate;
    this.lines = [new DelayLine(longest), new DelayLine(longest)];
  }

  protected update() {
    const mix = this.knobs.mix.value / 100;
    this.dry = Math.cos((mix * Math.PI) / 2);
    this.wet = Math.sin((mix * Math.PI) / 2);
    // Pitch drift grows with speed, so the swing narrows for fast settings.
    const rate = this.knobs.rate.value;
    this.swing =
      ((this.knobs.depth.value / 100) *
        CHORUS_SWING_MS *
        this.sampleRate *
        Math.min(1, 1.2 / rate)) /
      1000;
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const { dryRamp, wetRamp, swingRamp } = this;
    const [a, b] = this.lines;
    let dry = dryRamp.from(this.dry, length);
    let wet = wetRamp.from(this.wet, length);
    let swing = swingRamp.from(this.swing, length);
    const middle = (CHORUS_MS / 1000) * this.sampleRate;
    const step = (TAU * this.knobs.rate.value) / this.sampleRate;
    let { phase } = this;
    for (let i = 0; i < length; i++) {
      phase += step;
      dry += dryRamp.step;
      wet += wetRamp.step;
      swing += swingRamp.step;
      const x = left[i];
      a.write(x);
      left[i] = x * dry + a.readSmooth(middle + swing * Math.sin(phase)) * wet;
      if (right) {
        // A quarter turn apart, so the sound leans from side to side.
        const y = right[i];
        b.write(y);
        right[i] =
          y * dry + b.readSmooth(middle + swing * Math.cos(phase)) * wet;
      }
    }
    this.phase = phase % TAU;
  }

  reset() {
    for (const line of this.lines) line.reset();
    this.dryRamp.reset();
    this.wetRamp.reset();
    this.swingRamp.reset();
  }
}

const FLANGER_LONGEST_MS = 16;

export class FlangerEffect extends Effect<"flanger"> {
  private readonly lines: readonly [DelayLine, DelayLine];
  private phase = 0;
  private wet = 0;
  private near = 0;
  private far = 0;
  private readonly wetRamp = new Ramp();
  private readonly nearRamp = new Ramp();
  private readonly farRamp = new Ramp();
  private readonly feedbackRamp = new Ramp();

  constructor(params: FxParams<"flanger">, context: EffectContext) {
    super("flanger", params, context);
    const longest = (FLANGER_LONGEST_MS / 1000) * this.sampleRate;
    this.lines = [new DelayLine(longest), new DelayLine(longest)];
  }

  protected update() {
    const { mix, depth, delay } = this.knobs;
    this.wet = (mix.value / 100) * 1.4;
    const base = (delay.value / 1000) * this.sampleRate;
    this.near = Math.max(4, base * 0.5);
    this.far =
      this.near +
      (depth.value / 100) *
        (Math.min(
          base * 3,
          (FLANGER_LONGEST_MS * 0.9 * this.sampleRate) / 1000,
        ) -
          this.near);
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const { wetRamp, nearRamp, farRamp, feedbackRamp } = this;
    const [a, b] = this.lines;
    let wet = wetRamp.from(this.wet, length);
    let near = nearRamp.from(this.near, length);
    let far = farRamp.from(this.far, length);
    let feedback = feedbackRamp.from(
      (this.knobs.feedback.value / 100) * 0.97,
      length,
    );
    const step = (TAU * this.knobs.rate.value) / this.sampleRate;
    let { phase } = this;
    for (let i = 0; i < length; i++) {
      phase += step;
      wet += wetRamp.step;
      near += nearRamp.step;
      far += farRamp.step;
      feedback += feedbackRamp.step;
      const dry = 1.4 - wet;
      const x = left[i];
      // The line is read before it is written, so one step back is `back - 1`.
      let turn = 0.5 - 0.5 * Math.cos(phase);
      let echo = a.readSmooth(near + (far - near) * turn * turn - 1);
      a.write(x + echo * feedback);
      left[i] = x * dry + echo * wet;
      if (right) {
        turn = 0.5 - 0.5 * Math.cos(phase + 1);
        const y = right[i];
        echo = b.readSmooth(near + (far - near) * turn * turn - 1);
        b.write(y + echo * feedback);
        right[i] = y * dry + echo * wet;
      }
    }
    this.phase = phase % TAU;
  }

  reset() {
    for (const line of this.lines) line.reset();
    this.wetRamp.reset();
    this.nearRamp.reset();
    this.farRamp.reset();
    this.feedbackRamp.reset();
  }
}

const PHASER_LOW_HZ = 180;
const PHASER_HIGH_HZ = 3200;
const PHASER_MOST_STAGES = 8;

export class PhaserEffect extends Effect<"phaser"> {
  private readonly stages: number;
  private readonly state = new Float64Array(PHASER_MOST_STAGES * 2 + 2);
  private phase = 0;
  private readonly leftRamp = new Ramp();
  private readonly rightRamp = new Ramp();
  private readonly wetRamp = new Ramp();
  private readonly feedbackRamp = new Ramp();

  constructor(params: FxParams<"phaser">, context: EffectContext) {
    super("phaser", params, context);
    this.stages = Number(this.choices.stages);
  }

  protected update() {}

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    this.phase =
      (this.phase + (TAU * this.knobs.rate.value * length) / this.sampleRate) %
      TAU;
    const wet = this.wetRamp.from(this.knobs.mix.value / 100, length);
    const feedback = this.feedbackRamp.from(
      this.knobs.feedback.value / 100,
      length,
    );
    this.sweep(left, length, 0, this.phase, this.leftRamp, wet, feedback);
    if (right) {
      this.sweep(
        right,
        length,
        PHASER_MOST_STAGES + 1,
        this.phase + 0.7,
        this.rightRamp,
        wet,
        feedback,
      );
    }
  }

  private sweep(
    samples: Float32Array,
    length: number,
    base: number,
    phase: number,
    ramp: Ramp,
    wet: number,
    feedback: number,
  ) {
    const { state, stages, wetRamp, feedbackRamp } = this;
    const depth = this.knobs.depth.value / 100;
    const turn = 0.5 + 0.5 * depth * Math.sin(phase);
    const hz = PHASER_LOW_HZ * (PHASER_HIGH_HZ / PHASER_LOW_HZ) ** turn;
    const g = Math.tan((Math.PI * hz) / this.sampleRate);
    let k = ramp.from((g - 1) / (g + 1), length);
    const echoAt = base + PHASER_MOST_STAGES;
    let echo = state[echoAt];
    for (let i = 0; i < length; i++) {
      k += ramp.step;
      wet += wetRamp.step;
      feedback += feedbackRamp.step;
      const x = samples[i];
      let v = x + echo * feedback;
      for (let s = 0; s < stages; s++) {
        const y = k * v + state[base + s];
        state[base + s] = v - k * y;
        v = y;
      }
      echo = v;
      samples[i] = (x * (1 - wet) + v * wet) * 1.25;
    }
    state[echoAt] = Math.abs(echo) < 1e-20 ? 0 : echo;
  }

  reset() {
    this.state.fill(0);
    this.leftRamp.reset();
    this.rightRamp.reset();
    this.wetRamp.reset();
    this.feedbackRamp.reset();
  }
}

export class TremoloEffect extends Effect<"tremolo"> {
  private readonly soften: number;
  private phase = 0;
  private swing = 1;
  private readonly depthRamp = new Ramp();
  private square = false;

  constructor(params: FxParams<"tremolo">, context: EffectContext) {
    super("tremolo", params, context);
    this.square = this.choices.shape === "square";
    this.soften = smoothing(0.002, this.sampleRate);
  }

  override setChoice(_id: string, value: string): boolean {
    this.square = value === "square";
    return true;
  }

  protected update() {}

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const step = (TAU * this.knobs.rate.value) / this.sampleRate;
    let depth = this.depthRamp.from(this.knobs.depth.value / 100, length);
    let { phase, swing } = this;
    for (let i = 0; i < length; i++) {
      phase += step;
      depth += this.depthRamp.step;
      const wave = Math.cos(phase);
      const wanted = this.square ? (wave > 0 ? 1 : 0) : 0.5 + 0.5 * wave;
      swing += (wanted - swing) * this.soften;
      const gain = 1 - depth * (1 - swing);
      left[i] *= gain;
      if (right) right[i] *= gain;
    }
    this.phase = phase % TAU;
    this.swing = swing;
  }

  reset() {
    this.phase = 0;
    this.swing = 1;
    this.depthRamp.reset();
  }
}
