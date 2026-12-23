import type {
  LiveDevice,
  LiveInputErrorCode,
  LiveLatency,
} from "@chordtune/audio/browser";

/**
 * What the rest of the site may know about the live guitar without loading the engine. The graph
 * itself is in `live-rig.ts` and outlives any page.
 */
import type { SoundFile } from "./file-store";
import type { InputGear } from "./gear";
import type { PhraseId } from "./phrases";

export type InputStatus =
  | "off"
  | "starting"
  | "on"
  /** Unplugged while playing: comes back by itself when plugged in again. */
  | "lost"
  | "error";

/** Why the guitar is silent although the input is open. */
export type MuteReason =
  "you" | "speakers" | "headphones-out" | "howl" | "tuning";

export type CalibrationStep = "silence" | "strum";
export type CalibrationResult = "done" | "nothing-heard" | "not-quiet";

export type OutputDevice = { id: string; label: string };

export type LiveState = {
  input: InputStatus;
  error: LiveInputErrorCode | null;
  muted: MuteReason | null;
  device: LiveDevice | null;
  channel: number;
  channels: number;
  gear: InputGear;
  devices: readonly LiveDevice[];
  /** Empty when the browser cannot choose. */
  outputs: readonly OutputDevice[];
  outputId: string | null;
  volume: number;
  latency: LiveLatency | null;
  /** The phrase that plays through the chain instead of the guitar. */
  phrase: PhraseId | null;
  phraseLoading: boolean;
  calibrating: CalibrationStep | null;
  calibrated: CalibrationResult | null;
  /** The player's own cabinet impulse. */
  cabinet: SoundFile | null;
};

export type LiveStore = {
  get: () => LiveState;
  set: (patch: Partial<LiveState>) => void;
  subscribe: (listener: () => void) => () => void;
};

export const INITIAL_STATE: LiveState = {
  input: "off",
  error: null,
  muted: null,
  device: null,
  channel: 0,
  channels: 1,
  gear: { gainDb: 0, gate: false, gateDb: -60 },
  devices: [],
  outputs: [],
  outputId: null,
  volume: 0.8,
  latency: null,
  phrase: null,
  phraseLoading: false,
  calibrating: null,
  calibrated: null,
  cabinet: null,
};

function createStore(): LiveStore {
  let state = INITIAL_STATE;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const liveStore = createStore();

/** Is the guitar taken by the browser right now, heard or not. */
export const isLive = ({ input }: LiveState) =>
  input === "on" || input === "lost";
