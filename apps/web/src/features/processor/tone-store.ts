import type { FxParamValue, FxType, Rig, RigPreset } from "@chordtune/audio";
import { parseRig, rigPreset } from "@chordtune/audio";

import { playThrough } from "./live-rig";
import {
  addDevice,
  firstTone,
  moveDevice,
  orderDevices,
  presetTone,
  removeDevice,
  setEnabled,
  setParam,
  type Tone,
  withOutput,
} from "./tone";
import {
  change,
  redo,
  startHistory,
  switchSide,
  type ToneHistory,
  toneNow,
  undo,
} from "./tone-history";

const STORAGE_KEY = "chordtune.processor.tone";
const SAVE_AFTER_MS = 400;

let history: ToneHistory = startHistory(firstTone());
let loaded = false;
let saving: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function save() {
  clearTimeout(saving);
  saving = undefined;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toneNow(history)));
  } catch {
    // Private mode: the tone lasts until the page is closed.
  }
}

if (typeof window !== "undefined") {
  // Closed right after the last turn of a knob.
  window.addEventListener("pagehide", () => {
    if (saving !== undefined) save();
  });
}

function publish(next: ToneHistory) {
  if (next === history) return;
  const rigBefore = toneNow(history).rig;
  history = next;
  const tone = toneNow(next);
  if (tone.rig !== rigBefore) playThrough(tone.rig);
  for (const listener of listeners) listener();
  clearTimeout(saving);
  saving = setTimeout(save, SAVE_AFTER_MS);
}

export function readTone(value: unknown): Tone | null {
  if (typeof value !== "object" || value === null) return null;
  const { rig, name, presetId, ownId } = value as Record<string, unknown>;
  const text = (each: unknown) => (typeof each === "string" ? each : null);
  try {
    return {
      rig: withOutput(parseRig(rig)),
      name: text(name),
      presetId: rigPreset(text(presetId) ?? "") ? text(presetId) : null,
      ownId: text(ownId),
    };
  } catch {
    return null;
  }
}

/** Brings back the tone of last time, once, after the page has been hydrated. */
export function wakeTone() {
  if (loaded) return;
  loaded = true;
  let saved: Tone | null = null;
  try {
    saved = readTone(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    // Unreadable: start with the clean one.
  }
  if (saved) history = startHistory(saved);
  playThrough(toneNow(history).rig);
  for (const listener of listeners) listener();
}

export const toneStore = {
  get: () => history,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

function edit(rig: Rig, key?: string) {
  const tone = toneNow(history);
  if (rig === tone.rig) return;
  publish(change(history, { ...tone, rig }, { key, at: performance.now() }));
}

const rigNow = () => toneNow(history).rig;

function take(tone: Tone) {
  publish(change(history, tone, { at: performance.now() }));
}

export const toneActions = {
  /** Another tone in place of this one; one step back returns it. */
  take,
  takePreset: (preset: RigPreset, tempo?: number | null) =>
    take(presetTone(preset, tempo)),
  /** The name and origin change, the sound does not. */
  rename(patch: Pick<Tone, "name" | "ownId">) {
    publish(
      change(
        history,
        { ...toneNow(history), ...patch },
        { at: performance.now() },
      ),
    );
  },
  param(slot: string, param: string, value: FxParamValue) {
    edit(setParam(rigNow(), slot, param, value), `${slot}.${param}`);
  },
  enabled(slot: string, on: boolean) {
    edit(setEnabled(rigNow(), slot, on));
  },
  tempo(tempo: number) {
    edit({ ...rigNow(), tempo }, "tempo");
  },
  /** Returns the id of the new device. */
  add(type: FxType): string {
    const { rig, id } = addDevice(rigNow(), type);
    edit(rig);
    return id;
  },
  remove(slot: string) {
    edit(removeDevice(rigNow(), slot));
  },
  order(ids: readonly string[]) {
    edit(orderDevices(rigNow(), ids));
  },
  move(slot: string, by: -1 | 1) {
    edit(moveDevice(rigNow(), slot, by));
  },
  undo: () => publish(undo(history)),
  redo: () => publish(redo(history)),
  side: (to: ToneHistory["side"]) => publish(switchSide(history, to)),
};
