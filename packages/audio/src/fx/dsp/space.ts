import type { FxParams } from "../modules";
import { DelayLine } from "./delay-line";
import { Effect, type EffectContext } from "./effect";
import { Ramp, SLICE, smoothing, softClip } from "./math";

const LONGEST_MS = 2000;
const TAP_FADE_SEC = 0.05;

const BEATS: Record<Exclude<FxParams<"delay">["sync"], "off">, number> = {
  "1/2": 2,
  "1/4": 1,
  "1/4t": 2 / 3,
  "1/8d": 3 / 4,
  "1/8": 1 / 2,
  "1/8t": 1 / 3,
  "1/16": 1 / 4,
};

/** Milliseconds of a note value at a tempo, halved until it fits the longest delay. */
export function syncedDelayMs(
  sync: Exclude<FxParams<"delay">["sync"], "off">,
  tempo: number,
): number {
  let ms = (60000 / tempo) * BEATS[sync];
  while (ms > LONGEST_MS) ms /= 2;
  return ms;
}

export class DelayEffect extends Effect<"delay"> {
  private readonly lines: readonly [DelayLine, DelayLine];
  private readonly dull = new Float64Array(2);
  private readonly rumble = new Float64Array(2);
  private readonly rumbleStep: number;
  private readonly fadeStep: number;
  private sync: FxParams<"delay">["sync"];
  private from = 0;
  private to = 0;
  private fade = 1;
  private dry = 1;
  private wet = 0;
  private readonly dryRamp = new Ramp();
  private readonly wetRamp = new Ramp();
  private dullStep = 1;
  private readonly feedbackRamp = new Ramp();
  private readonly spreadRamp = new Ramp();

  constructor(params: FxParams<"delay">, context: EffectContext) {
    super("delay", params, context);
    const longest = (LONGEST_MS / 1000) * this.sampleRate;
    this.lines = [new DelayLine(longest), new DelayLine(longest)];
    this.sync = this.choices.sync;
    this.rumbleStep = smoothing(1 / (2 * Math.PI * 70), this.sampleRate);
    this.fadeStep = 1 / (TAP_FADE_SEC * this.sampleRate);
  }

  override setChoice(_id: string, value: string): boolean {
    this.sync = value as FxParams<"delay">["sync"];
    return true;
  }

  protected update() {
    const mix = this.knobs.mix.value / 50;
    this.dry = Math.min(1, 2 - mix);
    this.wet = Math.min(1, mix);
    this.dullStep = smoothing(
      1 / (2 * Math.PI * this.knobs.tone.value),
      this.sampleRate,
    );
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const ms =
      this.sync === "off"
        ? this.knobs.time.target
        : syncedDelayMs(this.sync, this.context.tempo);
    const wanted = Math.round((ms / 1000) * this.sampleRate);
    if (this.to === 0) {
      this.to = wanted;
      this.from = wanted;
    } else if (wanted !== this.to && this.fade >= 1) {
      // Fading between two distances instead of sliding keeps the repeats in tune.
      this.from = this.to;
      this.to = wanted;
      this.fade = 0;
    }

    const { from, to, dullStep, rumbleStep, dull, rumble } = this;
    const { dryRamp, wetRamp, feedbackRamp, spreadRamp } = this;
    const [a, b] = this.lines;
    let dry = dryRamp.from(this.dry, length);
    let wet = wetRamp.from(this.wet, length);
    let feedback = feedbackRamp.from(this.knobs.feedback.value / 100, length);
    let spread = spreadRamp.from(this.knobs.spread.value / 100, length);
    let { fade } = this;
    for (let i = 0; i < length; i++) {
      dry += dryRamp.step;
      wet += wetRamp.step;
      feedback += feedbackRamp.step;
      spread += spreadRamp.step;
      const keep = 1 - spread;
      // The lines are read before they are written: one step back is `distance - 1`.
      let echoLeft = a.read(to - 1);
      let echoRight = right ? b.read(to - 1) : 0;
      if (fade < 1) {
        fade = Math.min(1, fade + this.fadeStep);
        echoLeft = echoLeft * fade + a.read(from - 1) * (1 - fade);
        if (right) echoRight = echoRight * fade + b.read(from - 1) * (1 - fade);
      }
      dull[0] += dullStep * (echoLeft - dull[0]);
      rumble[0] += rumbleStep * (dull[0] - rumble[0]);
      const backLeft = softClip(dull[0] - rumble[0]);
      const x = left[i];
      if (right) {
        dull[1] += dullStep * (echoRight - dull[1]);
        rumble[1] += rumbleStep * (dull[1] - rumble[1]);
        const backRight = softClip(dull[1] - rumble[1]);
        const y = right[i];
        a.write(
          x * keep +
            0.5 * (x + y) * spread +
            feedback * (backLeft * keep + backRight * spread),
        );
        b.write(y * keep + feedback * (backRight * keep + backLeft * spread));
        right[i] = y * dry + echoRight * wet;
      } else {
        a.write(x + feedback * backLeft);
      }
      left[i] = x * dry + echoLeft * wet;
    }
    this.fade = fade;
  }

  reset() {
    for (const line of this.lines) line.reset();
    this.dull.fill(0);
    this.rumble.fill(0);
    this.fade = 1;
    this.to = 0;
    this.dryRamp.reset();
    this.wetRamp.reset();
    this.feedbackRamp.reset();
    this.spreadRamp.reset();
  }
}

type Room = {
  /** Lengths of the eight loops, ms. */
  loops: readonly number[];
  /** Smears the attack before it enters the loops, ms. */
  blur: readonly number[];
  swirl: number;
  level: number;
};

const ROOMS: Record<Exclude<FxParams<"reverb">["space"], "spring">, Room> = {
  room: {
    loops: [11.3, 13.7, 16.1, 18.9, 21.7, 24.1, 27.7, 31.3],
    blur: [1.9, 2.7, 4.3],
    swirl: 0.12,
    level: 0.55,
  },
  hall: {
    loops: [41.3, 47.9, 53.3, 61.1, 67.9, 73.7, 81.1, 89.3],
    blur: [4.7, 7.3, 10.9, 14.3],
    swirl: 0.35,
    level: 0.75,
  },
  plate: {
    loops: [19.1, 23.9, 28.3, 33.1, 38.9, 43.7, 49.3, 55.9],
    blur: [2.3, 3.9, 6.1, 8.9],
    swirl: 0.25,
    level: 0.65,
  },
};

const LOOPS = 8;
const PRE_DELAY_LONGEST_MS = 160;

const SPRINGS = [
  { loop: 33.7, smear: 34 },
  { loop: 41.3, smear: 28 },
];
/** Springs pass almost nothing above this. */
const SPRING_TOP_HZ = 4200;
const SPRING_BEND = 0.62;

/** Late echoes from a network of eight loops, or two springs that chirp. */
export class ReverbEffect extends Effect<"reverb"> {
  private readonly before: DelayLine;
  private readonly tank: LoopTank | SpringTank;
  private readonly input = new Float64Array(SLICE);
  private readonly outLeft = new Float64Array(SLICE);
  private readonly outRight = new Float64Array(SLICE);
  private readonly rumbleStep: number;
  private rumble = 0;
  private wait = 0;
  private lastWait = -1;
  private dry = 1;
  private wet = 0;
  private readonly dryRamp = new Ramp();
  private readonly wetRamp = new Ramp();

  constructor(params: FxParams<"reverb">, context: EffectContext) {
    super("reverb", params, context);
    const { space } = this.choices;
    this.before = new DelayLine(
      (PRE_DELAY_LONGEST_MS / 1000) * this.sampleRate,
    );
    this.tank =
      space === "spring"
        ? new SpringTank(this.sampleRate)
        : new LoopTank(ROOMS[space], this.sampleRate);
    this.rumbleStep = smoothing(1 / (2 * Math.PI * 110), this.sampleRate);
  }

  protected update() {
    const { decay, preDelay, tone, mix } = this.knobs;
    this.tank.set(decay.value, tone.value);
    this.wait = Math.round((preDelay.target / 1000) * this.sampleRate);
    this.dry = Math.min(1, 2 - mix.value / 50);
    this.wet = Math.min(1, mix.value / 50);
  }

  protected run(
    left: Float32Array,
    right: Float32Array | null,
    length: number,
  ) {
    const { input, outLeft, outRight, before, wait } = this;
    const { dryRamp, wetRamp } = this;
    let dry = dryRamp.from(this.dry, length);
    let wet = wetRamp.from(this.wet, length);
    const from = this.lastWait < 0 ? wait : this.lastWait;
    this.lastWait = wait;
    for (let i = 0; i < length; i++) {
      const x = right ? 0.5 * (left[i] + right[i]) : left[i];
      this.rumble += this.rumbleStep * (x - this.rumble);
      before.write(x - this.rumble);
      const t = (i + 1) / length;
      input[i] =
        from === wait
          ? before.read(wait)
          : before.read(wait) * t + before.read(from) * (1 - t);
    }
    if (Math.abs(this.rumble) < 1e-20) this.rumble = 0;
    this.tank.run(input, outLeft, outRight, length);
    for (let i = 0; i < length; i++) {
      dry += dryRamp.step;
      wet += wetRamp.step;
      left[i] = left[i] * dry + outLeft[i] * wet;
      if (right) right[i] = right[i] * dry + outRight[i] * wet;
    }
  }

  reset() {
    this.before.reset();
    this.tank.reset();
    this.rumble = 0;
    this.lastWait = -1;
    this.dryRamp.reset();
    this.wetRamp.reset();
  }
}

class LoopTank {
  private readonly loops: DelayLine[];
  private readonly lengths: number[];
  private readonly blur: { line: DelayLine; length: number }[];
  private readonly dull = new Float64Array(LOOPS);
  private readonly echo = new Float64Array(LOOPS);
  private readonly fall = new Float64Array(LOOPS);
  private readonly fallStep = new Float64Array(LOOPS);
  private readonly wantedFall = new Float64Array(LOOPS);
  private readonly levelRamp = new Ramp();
  private fresh = true;
  private readonly swirl: number;
  private readonly swirlStep: number;
  private phase = 0;
  private damp = 1;
  private level = 0;

  constructor(
    private readonly room: Room,
    private readonly sampleRate: number,
  ) {
    const perMs = sampleRate / 1000;
    this.swirl = room.swirl * perMs;
    this.swirlStep = (2 * Math.PI * 0.7) / sampleRate;
    this.lengths = room.loops.map((ms) => Math.round(ms * perMs));
    this.loops = this.lengths.map((n) => new DelayLine(n + this.swirl + 4));
    this.blur = room.blur.map((ms) => {
      const length = Math.round(ms * perMs);
      return { line: new DelayLine(length), length };
    });
  }

  set(decay: number, toneHz: number) {
    for (let i = 0; i < LOOPS; i++) {
      this.wantedFall[i] =
        10 ** ((-3 * this.lengths[i]) / (decay * this.sampleRate));
    }
    this.damp = smoothing(1 / (2 * Math.PI * toneHz), this.sampleRate);
    // A longer tail piles up more energy; hold the loudness roughly even.
    this.level = this.room.level * Math.min(1.6, (1.6 / decay) ** 0.4);
  }

  run(
    input: Float64Array,
    left: Float64Array,
    right: Float64Array,
    length: number,
  ) {
    const { loops, lengths, blur, dull, echo, fall, damp, levelRamp } = this;
    const { fallStep, wantedFall } = this;
    if (this.fresh) {
      fall.set(wantedFall);
      this.fresh = false;
    }
    for (let k = 0; k < LOOPS; k++) {
      fallStep[k] = (wantedFall[k] - fall[k]) / length;
    }
    let level = levelRamp.from(this.level, length);
    for (let i = 0; i < length; i++) {
      let x = input[i];
      for (let b = 0; b < blur.length; b++) {
        const { line, length: back } = blur[b];
        const late = line.read(back - 1);
        const v = x - 0.65 * late;
        line.write(v);
        x = late + 0.65 * v;
      }
      this.phase += this.swirlStep;
      const sway = this.swirl * Math.sin(this.phase);
      let sum = 0;
      level += levelRamp.step;
      for (let k = 0; k < LOOPS; k++) {
        // Two of the loops breathe, so the tail does not ring on fixed notes.
        const late =
          k === 2
            ? loops[k].readSmooth(lengths[k] - 1 + sway)
            : k === 5
              ? loops[k].readSmooth(lengths[k] - 1 - sway)
              : loops[k].read(lengths[k] - 1);
        dull[k] += damp * (late - dull[k]);
        fall[k] += fallStep[k];
        echo[k] = dull[k] * fall[k];
        sum += echo[k];
      }
      sum *= 2 / LOOPS;
      for (let k = 0; k < LOOPS; k++) {
        loops[k].write(echo[k] - sum + (k % 2 ? -x : x) * 0.5);
      }
      left[i] = (echo[0] + echo[2] - echo[4] + echo[6]) * level;
      right[i] = (echo[1] - echo[3] + echo[5] + echo[7]) * -level;
    }
    this.phase %= 2 * Math.PI;
  }

  reset() {
    for (const loop of this.loops) loop.reset();
    for (const { line } of this.blur) line.reset();
    this.dull.fill(0);
    this.fresh = true;
    this.levelRamp.reset();
  }
}

/**
 * Each spring is a loop with a long chain of stretched allpasses inside: lows run ahead of highs
 * more with every bounce, which is the "boing".
 */
class SpringTank {
  private readonly springs: {
    line: DelayLine;
    length: number;
    smear: number;
    stretch: number;
    /** One ring per allpass, laid end to end. */
    rings: Float64Array;
    at: number;
    dull: Float64Array;
    fall: number;
    fallRamp: Ramp;
    bounce: Float64Array;
  }[];
  private damp = 1;

  constructor(private readonly sampleRate: number) {
    const stretch = Math.max(1, Math.round(sampleRate / (2 * SPRING_TOP_HZ)));
    this.springs = SPRINGS.map(({ loop, smear }) => {
      const length = Math.round((loop * sampleRate) / 1000);
      return {
        line: new DelayLine(length),
        length,
        smear,
        stretch,
        rings: new Float64Array(smear * stretch),
        at: 0,
        dull: new Float64Array(3),
        fall: 0,
        fallRamp: new Ramp(),
        bounce: new Float64Array(SLICE),
      };
    });
  }

  set(decay: number, toneHz: number) {
    for (const spring of this.springs) {
      // The allpasses hold the sound about as long again as the loop does.
      const around = (spring.length / this.sampleRate) * 1.4;
      spring.fall = 10 ** ((-3 * around) / decay);
    }
    this.damp = smoothing(
      1 / (2 * Math.PI * Math.min(toneHz, SPRING_TOP_HZ)),
      this.sampleRate,
    );
  }

  run(
    input: Float64Array,
    left: Float64Array,
    right: Float64Array,
    length: number,
  ) {
    for (let s = 0; s < this.springs.length; s++) {
      const spring = this.springs[s];
      const { line, bounce, rings, stretch, dull, fallRamp } = spring;
      let fall = fallRamp.from(spring.fall, length);
      for (let i = 0; i < length; i++) {
        fall += fallRamp.step;
        bounce[i] = input[i] - line.read(spring.length - 1 - i) * fall;
      }
      for (let p = 0; p < spring.smear; p++) {
        const base = p * stretch;
        let at = spring.at;
        for (let i = 0; i < length; i++) {
          const held = rings[base + at];
          const y = SPRING_BEND * bounce[i] + held;
          rings[base + at] = bounce[i] - SPRING_BEND * y;
          bounce[i] = y;
          if (++at === stretch) at = 0;
        }
      }
      spring.at = (spring.at + length) % stretch;
      for (let i = 0; i < length; i++) {
        dull[0] += this.damp * (bounce[i] - dull[0]);
        dull[1] += this.damp * (dull[0] - dull[1]);
        line.write(dull[1]);
        const y = dull[1] * 0.9;
        if (s === 0) {
          left[i] = y;
          right[i] = y * 0.4;
        } else {
          left[i] += y * 0.4;
          right[i] += y;
        }
      }
      if (Math.abs(dull[0]) + Math.abs(dull[1]) < 1e-20) dull.fill(0);
    }
  }

  reset() {
    for (const spring of this.springs) {
      spring.line.reset();
      spring.rings.fill(0);
      spring.dull.fill(0);
      spring.fallRamp.reset();
    }
  }
}
