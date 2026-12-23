import {
  fxKnobPosition,
  fxKnobValue,
  type FxNumberParam,
  type FxUnit,
} from "@chordtune/audio";

/** Smallest change worth making, so a knob stops at 380 ms and not at 378.4. */
function stepAt(param: FxNumberParam, value: number, fine: boolean): number {
  if (param.curve === "log") {
    const magnitude = 10 ** Math.floor(Math.log10(Math.abs(value)));
    return magnitude * (fine ? 0.01 : 0.05);
  }
  switch (param.unit) {
    case "level":
      return 0.1;
    case "dB":
      return fine ? 0.1 : 0.5;
    default:
      return fine ? 0.5 : 1;
  }
}

export function roundValue(
  param: FxNumberParam,
  value: number,
  fine = false,
): number {
  const step = stepAt(param, value, fine);
  const rounded = Number((Math.round(value / step) * step).toPrecision(6));
  return Math.min(param.max, Math.max(param.min, rounded));
}

/** The value after turning the knob by a part of its whole travel. */
export function turn(
  param: FxNumberParam,
  position: number,
  by: number,
  fine = false,
): { position: number; value: number } {
  const next = Math.min(1, Math.max(0, position + by));
  return {
    position: next,
    value: roundValue(param, fxKnobValue(param, next), fine),
  };
}

/** One press of an arrow: a fiftieth of the travel, but always a visible change. */
export function nudge(
  param: FxNumberParam,
  value: number,
  direction: 1 | -1,
  size: "fine" | "normal" | "page",
): number {
  const fine = size === "fine";
  const { value: next } = turn(
    param,
    fxKnobPosition(param, value),
    direction * (fine ? 0.004 : size === "page" ? 0.1 : 0.02),
    fine,
  );
  const least = stepAt(param, value, fine);
  const moved = Math.abs(next - value) >= least * 0.5;
  return moved ? next : roundValue(param, value + direction * least, fine);
}

export type UnitNames = Record<"dB" | "Hz" | "kHz" | "ms" | "s", string>;

/** «+2,5 дБ», «1,2 кГц», «380 мс», «4:1». */
export function formatValue(
  value: number,
  unit: FxUnit,
  locale: string,
  names: UnitNames,
): string {
  const number = (digits: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(locale, {
      maximumFractionDigits: digits,
      ...options,
    }).format(value);
  const scaled = (by: number, name: string) =>
    `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value / by)} ${name}`;
  switch (unit) {
    case "level":
      return number(1, { minimumFractionDigits: 1 });
    case "dB":
      return `${number(1, { signDisplay: "exceptZero" }).replace("-", "−")} ${names.dB}`;
    case "Hz":
      return value >= 1000
        ? scaled(1000, names.kHz)
        : `${number(2)} ${names.Hz}`;
    case "ms":
      return value >= 1000 ? scaled(1000, names.s) : `${number(1)} ${names.ms}`;
    case "s":
      return `${number(2)} ${names.s}`;
    case "%":
      return `${number(0)}%`;
    case "ratio":
      return `${number(1)}:1`;
  }
}

/** Reads what a person types: «2,5», "1.2k", «1,2 кГц», «−6 дБ». Null when it is not a number. */
export function readValue(text: string, param: FxNumberParam): number | null {
  const found = /([+-]?\d+(?:\.\d+)?)\s*(k|к|s|с)?/i.exec(
    text.replaceAll(",", ".").replaceAll("−", "-"),
  );
  if (!found) return null;
  const [, digits, suffix = ""] = found;
  const thousands =
    (param.unit === "Hz" && /k|к/i.test(suffix)) ||
    (param.unit === "ms" && /s|с/i.test(suffix));
  const value = Number(digits) * (thousands ? 1000 : 1);
  return Math.min(param.max, Math.max(param.min, value));
}
