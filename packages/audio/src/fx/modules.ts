/** What a knob shows next to its number. `level` is the 0…10 of an amp's front panel. */
export type FxUnit = "dB" | "Hz" | "ms" | "s" | "%" | "level" | "ratio";

/** How a knob travels: `log` spends equal turns on equal ratios, as for frequencies and times. */
export type FxCurve = "linear" | "log";

export type FxNumberParam = {
  readonly kind: "number";
  readonly id: string;
  readonly labelKey: string;
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly unit: FxUnit;
  readonly curve: FxCurve;
};

export type FxChoiceParam<V extends string = string> = {
  readonly kind: "choice";
  readonly id: string;
  readonly labelKey: string;
  readonly options: readonly { value: V; labelKey: string }[];
  readonly default: V;
};

export type FxParam = FxNumberParam | FxChoiceParam;
export type FxParamValue = number | string;

export type FxCategory =
  "dynamics" | "drive" | "amp" | "tone" | "modulation" | "space" | "output";

type NumberSpec = Omit<FxNumberParam, "id" | "labelKey">;
type ChoiceSpec<V extends string = string> = {
  readonly kind: "choice";
  readonly values: readonly V[];
  readonly default: V;
};
type Specs = Record<string, NumberSpec | ChoiceSpec>;

type ParamsOf<S extends Specs> = {
  readonly [K in keyof S]: S[K] extends ChoiceSpec<infer V>
    ? FxChoiceParam<V>
    : FxNumberParam;
};

function range(
  min: number,
  max: number,
  initial: number,
  unit: FxUnit,
  curve: FxCurve = "linear",
): NumberSpec {
  return { kind: "number", min, max, default: initial, unit, curve };
}

function choice<const V extends string>(
  values: readonly [V, ...V[]],
): ChoiceSpec<V> {
  return { kind: "choice", values, default: values[0] };
}

function define<const T extends string, S extends Specs>(
  type: T,
  category: FxCategory,
  specs: S,
) {
  const params: Record<string, FxParam> = {};
  for (const [id, spec] of Object.entries(specs)) {
    const labelKey = `fx.${type}.params.${id}`;
    params[id] =
      spec.kind === "number"
        ? { ...spec, id, labelKey }
        : {
            kind: "choice",
            id,
            labelKey,
            default: spec.default,
            options: spec.values.map((value) => ({
              value,
              labelKey: `fx.${type}.options.${id}.${value}`,
            })),
          };
  }
  return {
    type,
    category,
    labelKey: `fx.${type}.name`,
    params: params as ParamsOf<S>,
  };
}

const knob = (initial = 5) => range(0, 10, initial, "level");
const percent = (initial: number) => range(0, 100, initial, "%");

/**
 * Every block of the chain with everything a panel needs to draw it. The values are what is
 * stored in a rig; label keys are for the message files.
 */
export const FX_MODULES = {
  gate: define("gate", "dynamics", {
    threshold: range(-90, -20, -62, "dB"),
    release: range(10, 1000, 120, "ms", "log"),
    /** How far the closed gate turns the sound down. */
    range: range(6, 90, 60, "dB"),
  }),
  compressor: define("compressor", "dynamics", {
    threshold: range(-60, 0, -26, "dB"),
    ratio: range(1, 20, 4, "ratio", "log"),
    attack: range(0.1, 100, 8, "ms", "log"),
    release: range(20, 1000, 160, "ms", "log"),
    gain: range(-12, 24, 4, "dB"),
    mix: percent(100),
  }),
  wah: define("wah", "tone", {
    /** `auto` follows the picking, `pedal` is parked or moved by hand. */
    mode: choice(["auto", "pedal"]),
    position: percent(45),
    sensitivity: percent(60),
    resonance: knob(6),
    mix: percent(100),
  }),
  overdrive: define("overdrive", "drive", {
    /** `screamer` has the mid hump and keeps the clean bass, `blues` is wide open. */
    voice: choice(["screamer", "blues"]),
    drive: knob(4),
    tone: knob(5),
    level: range(-24, 24, 0, "dB"),
  }),
  distortion: define("distortion", "drive", {
    /** `orange` scoops the middle, `rodent` is raw with a lowpass, `metal` is two-stage. */
    voice: choice(["orange", "rodent", "metal"]),
    drive: knob(6),
    tone: knob(5),
    level: range(-24, 24, 0, "dB"),
  }),
  fuzz: define("fuzz", "drive", {
    /** `face` is lopsided and spitting, `muff` sustains and scoops. */
    voice: choice(["muff", "face"]),
    drive: knob(7),
    tone: knob(5),
    level: range(-24, 24, 0, "dB"),
  }),
  amp: define("amp", "amp", {
    voice: choice(["american", "jazz", "chime", "british", "highgain", "bass"]),
    gain: knob(4),
    bass: knob(5),
    middle: knob(5),
    treble: knob(5),
    presence: knob(5),
    master: knob(4),
  }),
  cabinet: define("cabinet", "amp", {
    cab: choice([
      "american-2x12",
      "jazz-2x12",
      "chime-2x12",
      "british-4x12",
      "modern-4x12",
      "tweed-1x12",
      "bass-8x10",
      "bass-1x15",
      "acoustic-body",
      "direct",
      "user",
    ]),
    /** 0 is the edge of the cone, 100 is its centre. */
    mic: percent(50),
    lowCut: range(20, 400, 60, "Hz", "log"),
    highCut: range(2000, 20000, 12000, "Hz", "log"),
    level: range(-24, 24, 0, "dB"),
  }),
  eq: define("eq", "tone", {
    lowCut: range(20, 500, 20, "Hz", "log"),
    low: range(-15, 15, 0, "dB"),
    lowMidHz: range(120, 1000, 350, "Hz", "log"),
    lowMid: range(-15, 15, 0, "dB"),
    highMidHz: range(600, 6000, 1800, "Hz", "log"),
    highMid: range(-15, 15, 0, "dB"),
    high: range(-15, 15, 0, "dB"),
    highCut: range(1500, 20000, 20000, "Hz", "log"),
    level: range(-24, 24, 0, "dB"),
  }),
  chorus: define("chorus", "modulation", {
    rate: range(0.05, 8, 0.8, "Hz", "log"),
    depth: percent(45),
    mix: percent(50),
  }),
  flanger: define("flanger", "modulation", {
    rate: range(0.02, 5, 0.25, "Hz", "log"),
    depth: percent(60),
    delay: range(0.3, 8, 1.5, "ms", "log"),
    feedback: range(-95, 95, 45, "%"),
    mix: percent(50),
  }),
  phaser: define("phaser", "modulation", {
    stages: choice(["4", "6", "8"]),
    rate: range(0.05, 8, 0.5, "Hz", "log"),
    depth: percent(70),
    feedback: range(0, 90, 20, "%"),
    mix: percent(50),
  }),
  tremolo: define("tremolo", "modulation", {
    shape: choice(["sine", "square"]),
    rate: range(0.5, 14, 5, "Hz", "log"),
    depth: percent(50),
  }),
  delay: define("delay", "space", {
    time: range(20, 2000, 380, "ms", "log"),
    /** Anything but `off` takes the time from the rig's tempo. */
    sync: choice(["off", "1/2", "1/4", "1/4t", "1/8d", "1/8", "1/8t", "1/16"]),
    feedback: range(0, 95, 30, "%"),
    /** Every repeat loses what is above this. */
    tone: range(800, 16000, 5000, "Hz", "log"),
    /** Repeats jump between the ears. Needs a stereo place in the chain. */
    spread: percent(0),
    mix: percent(25),
  }),
  reverb: define("reverb", "space", {
    space: choice(["room", "hall", "plate", "spring"]),
    decay: range(0.2, 10, 1.6, "s", "log"),
    preDelay: range(0, 150, 10, "ms"),
    tone: range(1000, 16000, 5000, "Hz", "log"),
    mix: percent(20),
  }),
  output: define("output", "output", {
    level: range(-40, 24, 0, "dB"),
    ceiling: range(-18, -0.5, -1, "dB"),
  }),
} as const;

export type FxType = keyof typeof FX_MODULES;

export type FxParams<T extends FxType> = {
  -readonly [
    K in keyof (typeof FX_MODULES)[T]["params"]
  ]: (typeof FX_MODULES)[T]["params"][K] extends FxChoiceParam<infer V>
    ? V
    : number;
};

/** In the order they usually stand on the floor. */
export const FX_TYPES = Object.keys(FX_MODULES) as FxType[];

export function fxParamList(type: FxType): FxParam[] {
  return Object.values(FX_MODULES[type].params);
}

export function fxParam(type: FxType, id: string): FxParam | undefined {
  const params: Record<string, FxParam> = FX_MODULES[type].params;
  return Object.hasOwn(params, id) ? params[id] : undefined;
}

export function defaultFxParams<T extends FxType>(type: T): FxParams<T> {
  return Object.fromEntries(
    fxParamList(type).map((param) => [param.id, param.default]),
  ) as FxParams<T>;
}

/** The nearest allowed value, or the default when it is not a value at all. */
export function clampFxParam(param: FxParam, value: unknown): FxParamValue {
  if (param.kind === "choice") {
    return param.options.some((option) => option.value === value)
      ? (value as string)
      : param.default;
  }
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(param.max, Math.max(param.min, value))
    : param.default;
}

/** Where a knob stands, 0…1, for a value. */
export function fxKnobPosition(param: FxNumberParam, value: number): number {
  const v = Math.min(param.max, Math.max(param.min, value));
  return param.curve === "log"
    ? Math.log(v / param.min) / Math.log(param.max / param.min)
    : (v - param.min) / (param.max - param.min);
}

/** The value a knob gives at a position of 0…1. */
export function fxKnobValue(param: FxNumberParam, position: number): number {
  const t = Math.min(1, Math.max(0, position));
  return param.curve === "log"
    ? param.min * (param.max / param.min) ** t
    : param.min + (param.max - param.min) * t;
}
