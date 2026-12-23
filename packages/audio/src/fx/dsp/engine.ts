import {
  clampFxParam,
  FX_MODULES,
  fxParam,
  type FxParamValue,
  type FxType,
} from "../modules";
import { clampTempo, type FxSlot, parseRig, type Rig } from "../rig";
import { AmpEffect } from "./amp";
import { CabinetEffect } from "./cabinet";
import { DriveEffect } from "./drive";
import {
  CompressorEffect,
  GateEffect,
  Limiter,
  OutputEffect,
} from "./dynamics";
import type { Effect, EffectContext } from "./effect";
import { SLICE } from "./math";
import {
  ChorusEffect,
  FlangerEffect,
  PhaserEffect,
  TremoloEffect,
} from "./modulation";
import { DelayEffect, ReverbEffect } from "./space";
import { EqEffect, WahEffect } from "./tone";

const BYPASS_FADE_SEC = 0.012;
const RIG_FADE_SEC = 0.04;
/** Nothing leaves the engine louder than this, whatever the rig says. */
const SAFE_CEILING = 0.98;
/** A sane input never gets here; a broken driver can. */
const INPUT_LIMIT = 4;

export type RigMeter = {
  /** Highest sample since the last reading, 1 is full scale. */
  input: number;
  output: number;
  /** Null when the rig has no working gate. */
  gateOpen: boolean | null;
  /** How far the final safety limiter turns the sound down, dB. */
  limiting: number;
};

function createEffect(slot: FxSlot, context: EffectContext): Effect {
  switch (slot.type) {
    case "gate":
      return new GateEffect(slot.params, context);
    case "compressor":
      return new CompressorEffect(slot.params, context);
    case "wah":
      return new WahEffect(slot.params, context);
    case "overdrive":
      return new DriveEffect("overdrive", slot.params, context);
    case "distortion":
      return new DriveEffect("distortion", slot.params, context);
    case "fuzz":
      return new DriveEffect("fuzz", slot.params, context);
    case "amp":
      return new AmpEffect(slot.params, context);
    case "cabinet":
      return new CabinetEffect(slot.params, context);
    case "eq":
      return new EqEffect(slot.params, context);
    case "chorus":
      return new ChorusEffect(slot.params, context);
    case "flanger":
      return new FlangerEffect(slot.params, context);
    case "phaser":
      return new PhaserEffect(slot.params, context);
    case "tremolo":
      return new TremoloEffect(slot.params, context);
    case "delay":
      return new DelayEffect(slot.params, context);
    case "reverb":
      return new ReverbEffect(slot.params, context);
    case "output":
      return new OutputEffect(slot.params, context);
  }
}

/** Room for the signal around an effect while it fades. */
type Scratch = readonly [
  Float32Array,
  Float32Array,
  Float32Array,
  Float32Array,
];

/** One pedal with its footswitch. */
class Pedal {
  readonly id: string;
  readonly type: FxType;
  effect: Effect;
  private leaving: Effect | null = null;
  private swap = 1;
  private again = false;
  private enabled: boolean;
  /** A block that starts from silence is let in gradually, or its echo would start with a click. */
  private feed = 1;
  private mix: number;
  private readonly fadeStep: number;

  constructor(
    private slot: FxSlot,
    private readonly context: EffectContext,
  ) {
    this.id = slot.id;
    this.type = slot.type;
    this.effect = createEffect(slot, context);
    this.enabled = slot.enabled;
    this.mix = slot.enabled ? 1 : 0;
    this.fadeStep = 1 / (BYPASS_FADE_SEC * context.sampleRate);
  }

  get working() {
    return this.enabled;
  }

  /** Take over the settings of the slot, which has the same id and type. */
  apply(slot: FxSlot) {
    let replace = false;
    const before = this.slot.params as Record<string, FxParamValue>;
    for (const [id, value] of Object.entries<FxParamValue>(slot.params)) {
      if (typeof value === "number") {
        this.effect.setKnob(id, value);
      } else if (before[id] !== value && !this.effect.setChoice(id, value)) {
        replace = true;
      }
    }
    this.slot = slot;
    if (slot.enabled && !this.enabled && this.mix === 0) {
      this.effect.restart();
      this.feed = 0;
    }
    this.enabled = slot.enabled;
    if (replace) this.replace();
  }

  /** A new voice or cabinet is another circuit: build it and fade over. */
  replace() {
    // Another change during the fade waits for its end.
    if (this.leaving) {
      this.again = true;
      return;
    }
    this.again = false;
    this.leaving = this.effect;
    this.swap = 0;
    this.feed = 0;
    this.effect = createEffect(this.slot, this.context);
  }

  process(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
    scratch: Scratch,
  ) {
    const to = this.enabled ? 1 : 0;
    if (this.mix === to && !this.leaving) {
      if (to) this.effect.process(left, right, length);
      return;
    }
    const [dryLeft, dryRight, oldLeft, oldRight] = scratch;
    for (let i = 0; i < length; i++) {
      dryLeft[i] = left[i];
      oldLeft[i] = left[i];
      if (right) {
        dryRight[i] = right[i];
        oldRight[i] = right[i];
      }
    }
    if (this.feed < 1) {
      let { feed } = this;
      for (let i = 0; i < length; i++) {
        feed = Math.min(1, feed + this.fadeStep);
        left[i] *= feed;
        if (right) right[i] *= feed;
      }
      this.feed = feed;
    }
    this.effect.process(left, right, length);
    if (this.leaving) {
      this.leaving.process(oldLeft, right ? oldRight : null, length);
      let { swap } = this;
      for (let i = 0; i < length; i++) {
        swap = Math.min(1, swap + this.fadeStep * 0.5);
        left[i] = left[i] * swap + oldLeft[i] * (1 - swap);
        if (right) right[i] = right[i] * swap + oldRight[i] * (1 - swap);
      }
      this.swap = swap;
      if (swap === 1) {
        this.leaving = null;
        if (this.again) this.replace();
      }
    }
    if (this.mix !== to || to === 0) {
      let { mix } = this;
      const step = to ? this.fadeStep : -this.fadeStep;
      for (let i = 0; i < length; i++) {
        mix = Math.min(1, Math.max(0, mix + step));
        left[i] = left[i] * mix + dryLeft[i] * (1 - mix);
        if (right) right[i] = right[i] * mix + dryRight[i] * (1 - mix);
      }
      this.mix = mix;
    }
  }

  reset() {
    this.effect.reset();
    this.leaving = null;
    this.swap = 1;
    this.feed = 1;
  }
}

/** A built rig. */
class Chain {
  readonly pedals: Pedal[];
  /**
   * A guitar and everything in front of its speaker is mono, as with a real amp: from this
   * pedal on the signal is stereo.
   */
  private readonly splitAt: number;
  private readonly scratch: Scratch;

  constructor(rig: Rig, context: EffectContext, stereo: boolean) {
    this.pedals = rig.chain.map((slot) => new Pedal(slot, context));
    this.splitAt = stereo
      ? 0
      : rig.chain.findLastIndex(({ type }) => {
          const { category } = FX_MODULES[type];
          return category === "drive" || category === "amp";
        }) + 1;
    this.scratch = [
      new Float32Array(SLICE),
      new Float32Array(SLICE),
      new Float32Array(SLICE),
      new Float32Array(SLICE),
    ];
  }

  matches(rig: Rig): boolean {
    return (
      rig.chain.length === this.pedals.length &&
      rig.chain.every(
        (slot, i) =>
          slot.id === this.pedals[i].id && slot.type === this.pedals[i].type,
      )
    );
  }

  process(left: Float32Array, right: Float32Array, length: number) {
    const { pedals, splitAt } = this;
    for (let p = 0; p < pedals.length; p++) {
      if (p === splitAt && p > 0) copy(left, right, length);
      pedals[p].process(left, p < splitAt ? null : right, length, this.scratch);
    }
    if (splitAt === pedals.length && splitAt > 0) copy(left, right, length);
  }

  reset() {
    for (const pedal of this.pedals) pedal.reset();
  }
}

function copy(from: Float32Array, to: Float32Array, length: number) {
  for (let i = 0; i < length; i++) to[i] = from[i];
}

export type RigEngineOptions = {
  /** Keep two separate channels all the way, for songs and stems. Costs up to twice as much. */
  stereo?: boolean;
};

/**
 * The whole processor without a browser: feed it blocks of any length. `process` does not
 * allocate; changing the order of the chain does, as it builds a second one to fade to.
 */
export class RigEngine {
  private rig: Rig;
  private chain: Chain;
  private leaving: Chain | null = null;
  private fade = 1;
  /** The order changed again before the last change had faded in. */
  private waiting = false;
  private readonly fadeStep: number;
  private readonly context: EffectContext;
  private readonly stereo: boolean;
  private readonly limiter: Limiter;
  private readonly left = new Float32Array(SLICE);
  private readonly right = new Float32Array(SLICE);
  private readonly oldLeft = new Float32Array(SLICE);
  private readonly oldRight = new Float32Array(SLICE);
  private inputGain = 1;
  private wantedInputGain = 1;
  private inputPeak = 0;
  private outputPeak = 0;
  private lowestGain = 1;

  constructor(
    readonly sampleRate: number,
    rig: Rig,
    { stereo = false }: RigEngineOptions = {},
  ) {
    this.rig = parseRig(rig);
    this.stereo = stereo;
    this.context = { sampleRate, tempo: this.rig.tempo, impulse: null };
    this.chain = new Chain(this.rig, this.context, stereo);
    this.fadeStep = 1 / (RIG_FADE_SEC * sampleRate);
    this.limiter = new Limiter(sampleRate);
  }

  /** Same pedals in the same order only move their knobs; anything else fades over. */
  setRig(rig: Rig) {
    this.rig = parseRig(rig);
    this.context.tempo = this.rig.tempo;
    if (!this.waiting && this.chain.matches(this.rig)) {
      this.applyAll();
    } else if (this.leaving) {
      this.waiting = true;
    } else {
      this.rebuild();
    }
  }

  /** Unknown pedals and settings are ignored: the panel may be a step ahead or behind. */
  setParam(slotId: string, paramId: string, value: FxParamValue) {
    const slot = this.rig.chain.find(({ id }) => id === slotId);
    const param = slot && fxParam(slot.type, paramId);
    if (!slot || !param) return;
    const params = { ...slot.params, [paramId]: clampFxParam(param, value) };
    this.change({ ...slot, params } as FxSlot);
  }

  setEnabled(slotId: string, enabled: boolean) {
    const slot = this.rig.chain.find(({ id }) => id === slotId);
    if (slot) this.change({ ...slot, enabled });
  }

  setTempo(tempo: number) {
    this.rig.tempo = clampTempo(tempo);
    this.context.tempo = this.rig.tempo;
  }

  /** Evens out guitars and interfaces, 1 leaves the input alone. Not part of the rig. */
  setInputGain(gain: number) {
    this.wantedInputGain = Number.isFinite(gain)
      ? Math.min(32, Math.max(0, gain))
      : 1;
  }

  /** Response of the `user` cabinet from `prepareImpulse`, null to take it out. */
  setImpulse(impulse: Float32Array | null) {
    this.context.impulse = impulse;
    for (const pedal of this.chain.pedals) {
      if (pedal.type === "cabinet") pedal.replace();
    }
  }

  /** `inputRight` may be missing or the same as the left; outputs may be the inputs. */
  process(
    inputLeft: Float32Array,
    inputRight: Float32Array | null,
    outputLeft: Float32Array,
    outputRight: Float32Array | null,
    length = inputLeft.length,
  ) {
    for (let from = 0; from < length; from += SLICE) {
      const n = Math.min(SLICE, length - from);
      this.load(inputLeft, inputRight, from, n);
      this.slice(n);
      const { left, right } = this;
      let { outputPeak } = this;
      for (let i = 0; i < n; i++) {
        const l = left[i];
        const r = right[i];
        outputPeak = Math.max(outputPeak, l, -l, r, -r);
        outputLeft[from + i] = outputRight ? l : 0.5 * (l + r);
        if (outputRight) outputRight[from + i] = r;
      }
      this.outputPeak = outputPeak;
    }
  }

  /** Levels since the previous call. Writes into `out` so the audio thread allocates nothing. */
  readMeter(out: RigMeter): RigMeter {
    const gate = this.chain.pedals.find(
      (pedal) => pedal.type === "gate" && pedal.working,
    );
    out.input = this.inputPeak;
    out.output = this.outputPeak;
    out.gateOpen = gate ? (gate.effect as GateEffect).open : null;
    out.limiting = this.lowestGain < 1 ? -20 * Math.log10(this.lowestGain) : 0;
    this.inputPeak = 0;
    this.outputPeak = 0;
    this.lowestGain = 1;
    return out;
  }

  /** Cut all tails and echoes. */
  reset() {
    this.chain.reset();
    this.leaving = null;
    this.fade = 1;
    this.limiter.reset();
  }

  private change(slot: FxSlot) {
    this.rig.chain = this.rig.chain.map((other) =>
      other.id === slot.id ? slot : other,
    );
    // While another order waits its turn the settings travel with the rig.
    this.chain.pedals.find(({ id }) => id === slot.id)?.apply(slot);
  }

  private applyAll() {
    this.rig.chain.forEach((slot, i) => this.chain.pedals[i].apply(slot));
  }

  private rebuild() {
    this.waiting = false;
    this.leaving = this.chain;
    this.fade = 0;
    this.chain = new Chain(this.rig, this.context, this.stereo);
  }

  private load(
    inputLeft: Float32Array,
    inputRight: Float32Array | null,
    from: number,
    length: number,
  ) {
    const { left, right } = this;
    const gainStep = (this.wantedInputGain - this.inputGain) / length;
    let gain = this.inputGain;
    let peak = this.inputPeak;
    for (let i = 0; i < length; i++) {
      gain += gainStep;
      let l = inputLeft[from + i];
      let r = inputRight ? inputRight[from + i] : l;
      if (!(l <= INPUT_LIMIT && l >= -INPUT_LIMIT)) l = guard(l);
      if (!(r <= INPUT_LIMIT && r >= -INPUT_LIMIT)) r = guard(r);
      if (!this.stereo && inputRight) {
        l = 0.5 * (l + r);
        r = l;
      }
      peak = Math.max(peak, l, -l, r, -r);
      left[i] = l * gain;
      right[i] = r * gain;
    }
    this.inputGain = this.wantedInputGain;
    this.inputPeak = peak;
  }

  private slice(length: number) {
    const { left, right, oldLeft, oldRight } = this;
    if (this.leaving) {
      copy(left, oldLeft, length);
      copy(right, oldRight, length);
      this.leaving.process(oldLeft, oldRight, length);
      let feed = this.fade;
      for (let i = 0; i < length; i++) {
        feed = Math.min(1, feed + this.fadeStep * 2);
        left[i] *= feed;
        right[i] *= feed;
      }
    }
    this.chain.process(left, right, length);
    if (this.leaving) {
      let { fade } = this;
      for (let i = 0; i < length; i++) {
        fade = Math.min(1, fade + this.fadeStep);
        left[i] = left[i] * fade + oldLeft[i] * (1 - fade);
        right[i] = right[i] * fade + oldRight[i] * (1 - fade);
      }
      this.fade = fade;
      if (fade === 1) {
        this.leaving = null;
        if (this.waiting) this.rebuild();
      }
    }

    // One bad number inside a filter would stay there forever.
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += Math.abs(left[i]) + Math.abs(right[i]);
    }
    if (!Number.isFinite(sum)) {
      this.reset();
      left.fill(0);
      right.fill(0);
    }
    this.lowestGain = Math.min(
      this.lowestGain,
      this.limiter.run(left, right, length, SAFE_CEILING),
    );
  }
}

function guard(x: number): number {
  return x > INPUT_LIMIT ? INPUT_LIMIT : x < -INPUT_LIMIT ? -INPUT_LIMIT : 0;
}
