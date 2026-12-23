import {
  clampFxParam,
  defaultFxParams,
  FX_MODULES,
  fxParamList,
  type FxParams,
  type FxType,
} from "./modules";

export const RIG_VERSION = 1;
export const RIG_MAX_SLOTS = 24;
export const RIG_MIN_TEMPO = 30;
export const RIG_MAX_TEMPO = 300;

/** One pedal in the chain. The id tells two of the same type apart and survives reordering. */
export type FxSlot<T extends FxType = FxType> = T extends FxType
  ? { id: string; type: T; enabled: boolean; params: FxParams<T> }
  : never;

/** A whole pedalboard: the signal goes through `chain` from first to last. */
export type Rig = {
  version: typeof RIG_VERSION;
  /** Beats per minute, for effects that follow the song. */
  tempo: number;
  chain: FxSlot[];
};

export class RigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RigError";
  }
}

export function createSlot<T extends FxType>(
  type: T,
  params: Partial<FxParams<T>> = {},
  { id = type as string, enabled = true } = {},
): FxSlot<T> {
  return {
    id,
    type,
    enabled,
    params: { ...defaultFxParams(type), ...params },
  } as FxSlot<T>;
}

/** Puts slots together, giving a second pedal of the same type its own id. */
export function createRig(slots: readonly FxSlot[], tempo = 120): Rig {
  const taken = new Set<string>();
  return {
    version: RIG_VERSION,
    tempo,
    chain: slots.map((slot) => {
      const id = freeId(slot.id, taken);
      taken.add(id);
      return { ...slot, id };
    }),
  };
}

function freeId(wanted: string, taken: ReadonlySet<string>): string {
  let id = wanted;
  for (let n = 2; taken.has(id); n++) {
    id = `${wanted}-${n}`;
  }
  return id;
}

/** An id for one more pedal of this type. */
export function nextSlotId(rig: Rig, type: FxType): string {
  return freeId(type, new Set(rig.chain.map((slot) => slot.id)));
}

/**
 * Reads a rig from JSON, a string or an already parsed value. A shape that is not a rig throws
 * `RigError`; a number out of range is moved to the nearest end, a missing setting gets its
 * default and an unknown one is dropped, so older and hand-written rigs still open.
 */
export function parseRig(input: unknown): Rig {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      throw new RigError("not JSON");
    }
  }
  if (!isRecord(value)) {
    throw new RigError("a rig must be an object");
  }
  if (value.version !== RIG_VERSION) {
    throw new RigError(`unsupported rig version ${String(value.version)}`);
  }
  if (!Array.isArray(value.chain)) {
    throw new RigError("chain must be an array");
  }
  if (value.chain.length > RIG_MAX_SLOTS) {
    throw new RigError(`more than ${RIG_MAX_SLOTS} effects`);
  }
  const ids = new Set<string>();
  const chain = value.chain.map((slot: unknown, index) => {
    const where = `chain[${index}]`;
    if (!isRecord(slot)) {
      throw new RigError(`${where} must be an object`);
    }
    const { id, type, enabled, params } = slot;
    if (typeof type !== "string" || !Object.hasOwn(FX_MODULES, type)) {
      throw new RigError(`${where}: unknown effect ${String(type)}`);
    }
    if (typeof id !== "string" || !id || id.length > 64) {
      throw new RigError(`${where}: an effect needs an id`);
    }
    if (ids.has(id)) {
      throw new RigError(`${where}: id ${id} is taken`);
    }
    ids.add(id);
    const given = isRecord(params) ? params : {};
    return {
      id,
      type,
      enabled: enabled !== false,
      params: Object.fromEntries(
        fxParamList(type as FxType).map((param) => [
          param.id,
          clampFxParam(param, given[param.id]),
        ]),
      ),
    } as FxSlot;
  });
  return { version: RIG_VERSION, tempo: clampTempo(value.tempo), chain };
}

export function serializeRig(rig: Rig): string {
  return JSON.stringify(parseRig(rig));
}

export function clampTempo(tempo: unknown): number {
  return typeof tempo === "number" && Number.isFinite(tempo)
    ? Math.min(RIG_MAX_TEMPO, Math.max(RIG_MIN_TEMPO, tempo))
    : 120;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
