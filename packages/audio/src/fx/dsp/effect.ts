import {
  clampFxParam,
  FX_MODULES,
  type FxParam,
  type FxParams,
  type FxParamValue,
  type FxType,
} from "../modules";
import { Glide } from "./math";

/** What does not fit in the block's own settings. */
export type EffectContext = {
  readonly sampleRate: number;
  tempo: number;
  /** Impulse response of the `user` cabinet, already at the context's rate. */
  impulse: Float32Array | null;
};

type NumberIds<T extends FxType> = {
  [K in keyof FxParams<T>]: FxParams<T>[K] extends number ? K : never;
}[keyof FxParams<T>];
type ChoiceIds<T extends FxType> = Exclude<keyof FxParams<T>, NumberIds<T>>;

/**
 * One block of the chain. Sound is processed in place, at most `SLICE` samples at a time;
 * `right` is null while the signal is still mono.
 */
export abstract class Effect<T extends FxType = FxType> {
  protected readonly knobs = {} as Record<NumberIds<T>, Glide>;
  protected readonly choices = {} as Pick<FxParams<T>, ChoiceIds<T>>;
  protected readonly sampleRate: number;
  private readonly moving: Glide[] = [];
  private stale = true;

  constructor(
    readonly type: T,
    params: FxParams<T>,
    protected readonly context: EffectContext,
  ) {
    this.sampleRate = context.sampleRate;
    const knobs = this.knobs as Record<string, Glide>;
    const choices = this.choices as Record<string, string>;
    const given = params as Record<string, FxParamValue>;
    for (const param of Object.values<FxParam>(FX_MODULES[type].params)) {
      const value = clampFxParam(param, given[param.id]);
      if (param.kind === "number") {
        const knob = new Glide(
          value as number,
          param.max - param.min,
          context.sampleRate,
        );
        knobs[param.id] = knob;
        this.moving.push(knob);
      } else {
        choices[param.id] = value as string;
      }
    }
  }

  setKnob(id: string, value: number) {
    (this.knobs as Record<string, Glide>)[id]?.set(value);
  }

  /** False when the block cannot switch without a click; it is then replaced and crossfaded. */
  setChoice(_id: string, _value: string): boolean {
    return false;
  }

  process(left: Float32Array, right: Float32Array | null, length: number) {
    let moved = this.stale;
    for (let i = 0; i < this.moving.length; i++) {
      if (this.moving[i].next()) moved = true;
    }
    if (moved) {
      this.stale = false;
      this.update();
    }
    this.run(left, right, length);
  }

  /** Start over from silence with every knob where it was last turned to. */
  restart() {
    this.reset();
    for (const knob of this.moving) knob.settle();
    this.stale = true;
  }

  /** Work out filters and gains from the knobs. */
  protected abstract update(): void;
  protected abstract run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ): void;
  /** Silence whatever still rings inside. */
  abstract reset(): void;
}
