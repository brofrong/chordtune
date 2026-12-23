import {
  clampFxParam,
  createRig,
  createSlot,
  defaultFxParams,
  FX_MODULES,
  fxParam,
  type FxParamValue,
  type FxSlot,
  type FxType,
  type Rig,
  RIG_MAX_TEMPO,
  RIG_MIN_TEMPO,
} from "@chordtune/audio";

import { MAX_DEVICES, withOutput } from "./tone";

/**
 * A rig as one word that survives links and messengers and can still be read by a person:
 *
 *   t110~gate.threshold:-48~!compressor~amp.voice:jazz,gain:3.5~output.level:2
 *
 * `!` is a pedal that is switched off; settings at their defaults are left out.
 */
const CODE = /t\d+(?:\.\d+)?(?:~!?[a-z]+(?:\.[\w:,./-]*[\w])?)+/i;
export const MAX_NAME = 60;

export function rigToCode(rig: Rig): string {
  const devices = rig.chain.map((slot) => {
    const defaults = defaultFxParams(slot.type) as Record<string, FxParamValue>;
    const params = Object.entries<FxParamValue>(slot.params)
      .map(([id, value]) => [id, short(value)] as const)
      .filter(([id, value]) => value !== short(defaults[id]))
      .map(([id, value]) => `${id}:${value}`)
      .join(",");
    return `${slot.enabled ? "" : "!"}${slot.type}${params && `.${params}`}`;
  });
  return [`t${short(rig.tempo)}`, ...devices].join("~");
}

const short = (value: FxParamValue) =>
  typeof value === "number" ? String(+value.toFixed(2)) : value;

/** Null when it is not a rig. Devices and settings this version does not know are skipped. */
export function codeToRig(code: string): Rig | null {
  const [tempo, ...devices] = code.split("~");
  if (!/^t\d/i.test(tempo) || devices.length === 0) return null;
  const slots = devices.flatMap((text) => {
    const [, off, type, rest = ""] =
      /^(!?)([a-z]+)(?:\.(.*))?$/i.exec(text) ?? [];
    if (!type || !Object.hasOwn(FX_MODULES, type)) return [];
    const params: Record<string, FxParamValue> = {};
    for (const pair of rest.split(",")) {
      const [id, value = ""] = pair.split(":");
      const param = fxParam(type as FxType, id);
      if (!param || !value) continue;
      params[id] = clampFxParam(
        param,
        param.kind === "number" ? Number(value) : value,
      );
    }
    return createSlot(type as FxType, params, { enabled: !off }) as FxSlot;
  });
  if (slots.length === 0 || slots.length > MAX_DEVICES + 1) return null;
  const bpm = Math.min(
    RIG_MAX_TEMPO,
    Math.max(RIG_MIN_TEMPO, Number(tempo.slice(1)) || 120),
  );
  return withOutput(createRig(slots, bpm));
}

/** The query string of a link that opens the processor with this tone. */
export function toneQuery(name: string, rig: Rig): string {
  return `name=${encodeURIComponent(name)}&tone=${rigToCode(rig)}`;
}

export type SharedTone = { name: string | null; rig: Rig };

/** Finds a tone in whatever was pasted: a link, a bare code or a message with either inside. */
export function readShared(text: string): SharedTone | null {
  let plain = text;
  try {
    // A messenger may have escaped the link once more.
    if (/%(7E|3A|2C)/i.test(text)) plain = decodeURIComponent(text);
  } catch {
    // Not an escaped link after all.
  }
  const code = CODE.exec(plain)?.[0];
  const rig = code ? codeToRig(code) : null;
  if (!rig) return null;
  const named = /[?&]name=([^&\s]*)/.exec(text)?.[1];
  let name: string | null = null;
  try {
    name = named ? decodeURIComponent(named.replaceAll("+", " ")) : null;
  } catch {
    // The name is only a nicety.
  }
  return { name: name?.trim().slice(0, MAX_NAME) || null, rig };
}
