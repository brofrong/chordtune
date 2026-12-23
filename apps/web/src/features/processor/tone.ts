import {
  createSlot,
  FX_TYPES,
  type FxParamValue,
  type FxSlot,
  type FxType,
  nextSlotId,
  type Rig,
  RIG_MAX_SLOTS,
  type RigPreset,
  rigPreset,
  serializeRig,
} from "@chordtune/audio";

/** What is on the floor right now: the chain and where it came from. */
export type Tone = {
  rig: Rig;
  /** Null when the sound came from a preset and has not been given its own name. */
  name: string | null;
  presetId: string | null;
  /** The player's own saved tone this one started from. */
  ownId: string | null;
};

/** One place of the engine's limit is kept for the gate at the input. */
export const MAX_DEVICES = RIG_MAX_SLOTS - 1;
const FIRST_PRESET = "clean";

/** The rig always ends in one `output`: the page shows it as the end of the cable. */
export function withOutput(rig: Rig): Rig {
  const output = rig.chain.findLast(({ type }) => type === "output");
  return {
    ...rig,
    chain: [
      ...rig.chain.filter(({ type }) => type !== "output"),
      output ?? (createSlot("output") as FxSlot),
    ],
  };
}

export function presetTone(preset: RigPreset, tempo?: number | null): Tone {
  const rig = withOutput(preset.rig);
  return {
    rig: tempo ? { ...rig, tempo } : rig,
    name: null,
    presetId: preset.id,
    ownId: null,
  };
}

export function firstTone(): Tone {
  return presetTone(rigPreset(FIRST_PRESET)!);
}

/** The pedals between the input and the output. */
export function devicesOf(rig: Rig): FxSlot[] {
  return rig.chain.filter(({ type }) => type !== "output");
}

function withDevices(rig: Rig, devices: readonly FxSlot[]): Rig {
  return withOutput({
    ...rig,
    chain: [...devices, ...rig.chain.filter(({ type }) => type === "output")],
  });
}

/** Puts a new device where it usually stands: after everything that comes before it. */
export function addDevice(rig: Rig, type: FxType): { rig: Rig; id: string } {
  const devices = devicesOf(rig);
  const id = nextSlotId(rig, type);
  const place = FX_TYPES.indexOf(type);
  const at =
    devices.findLastIndex((slot) => FX_TYPES.indexOf(slot.type) <= place) + 1;
  return {
    rig: withDevices(
      rig,
      devices.toSpliced(at, 0, createSlot(type, {}, { id }) as FxSlot),
    ),
    id,
  };
}

export function removeDevice(rig: Rig, id: string): Rig {
  return withDevices(
    rig,
    devicesOf(rig).filter((slot) => slot.id !== id),
  );
}

export function orderDevices(rig: Rig, ids: readonly string[]): Rig {
  const byId = new Map(devicesOf(rig).map((slot) => [slot.id, slot]));
  const ordered = ids.flatMap((id) => byId.get(id) ?? []);
  return ordered.length === byId.size ? withDevices(rig, ordered) : rig;
}

export function moveDevice(rig: Rig, id: string, by: -1 | 1): Rig {
  const ids = devicesOf(rig).map((slot) => slot.id);
  const from = ids.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= ids.length) return rig;
  return orderDevices(rig, ids.toSpliced(from, 1).toSpliced(to, 0, id));
}

export function setParam(
  rig: Rig,
  slotId: string,
  paramId: string,
  value: FxParamValue,
): Rig {
  return {
    ...rig,
    chain: rig.chain.map((slot) =>
      slot.id === slotId
        ? ({ ...slot, params: { ...slot.params, [paramId]: value } } as FxSlot)
        : slot,
    ),
  };
}

export function setEnabled(rig: Rig, slotId: string, enabled: boolean): Rig {
  return {
    ...rig,
    chain: rig.chain.map((slot) =>
      slot.id === slotId ? { ...slot, enabled } : slot,
    ),
  };
}

/** Tempo is left out: it follows the song and does not make the tone another one. */
export function sameSound(a: Rig, b: Rig): boolean {
  return (
    serializeRig({ ...withOutput(a), tempo: 120 }) ===
    serializeRig({ ...withOutput(b), tempo: 120 })
  );
}

/** The cheapest way for the audio thread to get from one rig to the other. */
export type RigChange =
  | { type: "param"; slot: string; param: string; value: FxParamValue }
  | { type: "enabled"; slot: string; enabled: boolean }
  | { type: "tempo"; tempo: number };

/** Null when the order or the set of devices differs and the whole rig has to be sent. */
export function rigChanges(from: Rig, to: Rig): RigChange[] | null {
  if (from.chain.length !== to.chain.length) return null;
  const changes: RigChange[] = [];
  if (from.tempo !== to.tempo) changes.push({ type: "tempo", tempo: to.tempo });
  for (const [i, slot] of to.chain.entries()) {
    const before = from.chain[i];
    if (before.id !== slot.id || before.type !== slot.type) return null;
    if (before === slot) continue;
    const old = before.params as Record<string, FxParamValue>;
    for (const [param, value] of Object.entries<FxParamValue>(slot.params)) {
      if (old[param] !== value) {
        changes.push({ type: "param", slot: slot.id, param, value });
      }
    }
    if (before.enabled !== slot.enabled) {
      changes.push({ type: "enabled", slot: slot.id, enabled: slot.enabled });
    }
  }
  return changes;
}
