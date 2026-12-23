import { prepareImpulse } from "../fx/dsp/cab-ir";
import type { RigMeter } from "../fx/dsp/engine";
import { dbToGain } from "../fx/dsp/math";
import { clampFxParam, fxParam, type FxParamValue } from "../fx/modules";
import { clampTempo, type FxSlot, parseRig, type Rig } from "../fx/rig";
import {
  FX_PROCESSOR_NAME,
  type FxProcessorOptions,
  type FxRequest,
  type FxResponse,
} from "./fx-protocol";
import { FX_WORKLET_SOURCE } from "./fx-worklet.generated";

export type RigNodeOptions = {
  /** For songs and stems: both channels go through everything. A guitar needs only one. */
  stereo?: boolean;
  /** Level of the source before the first effect, dB. See `setInputGain`. */
  inputGainDb?: number;
};

export type RigNode = {
  /** Connect a source here… */
  readonly input: AudioNode;
  /** …and this to `destination` or the next node. Always stereo. */
  readonly output: AudioNode;
  /** The current settings, ready to be saved. A new object after every change. */
  readonly rig: Rig;
  /** Same effects in the same order glide to the new settings; another chain fades over. */
  setRig(rig: Rig): void;
  /** For knobs being dragged. Values are clamped, unknown ids ignored. */
  setParam(slotId: string, paramId: string, value: FxParamValue): void;
  setEnabled(slotId: string, enabled: boolean): void;
  setTempo(bpm: number): void;
  /**
   * Matches the instrument to the presets, which expect hard strums to peak near −10 dB on the
   * input meter. Belongs to the player's gear, so it is not saved in the rig.
   */
  setInputGain(db: number): void;
  /** Response for the `user` cabinet, null to forget it. */
  setImpulse(impulse: AudioBuffer | null): void;
  /** About 30 times a second. Returns the way to stop listening. */
  onMeter(listener: (meter: RigMeter) => void): () => void;
  /** Cut the echoes, as when a song is stopped. */
  reset(): void;
  dispose(): void;
};

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

function loadProcessor(context: BaseAudioContext): Promise<void> {
  let loading = loaded.get(context);
  if (!loading) {
    const url = URL.createObjectURL(
      new Blob([FX_WORKLET_SOURCE], { type: "application/javascript" }),
    );
    loading = context.audioWorklet
      .addModule(url)
      .finally(() => URL.revokeObjectURL(url));
    loaded.set(context, loading);
    // Let the next call try again.
    loading.catch(() => loaded.delete(context));
  }
  return loading;
}

/** False on plain http and in browsers without AudioWorklet. */
export function canProcessLive(): boolean {
  return (
    typeof AudioWorkletNode !== "undefined" &&
    typeof AudioContext !== "undefined" &&
    "audioWorklet" in AudioContext.prototype
  );
}

/** Puts a rig on the audio thread. Works in an `OfflineAudioContext` too. */
export async function createRigNode(
  context: BaseAudioContext,
  rig: Rig,
  { stereo = false, inputGainDb = 0 }: RigNodeOptions = {},
): Promise<RigNode> {
  let current = parseRig(rig);
  await loadProcessor(context);
  const processorOptions: FxProcessorOptions = {
    rig: current,
    stereo,
    gain: dbToGain(inputGainDb),
  };
  const node = new AudioWorkletNode(context, FX_PROCESSOR_NAME, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: stereo ? 2 : 1,
    channelCountMode: "explicit",
    processorOptions,
  });
  const listeners = new Set<(meter: RigMeter) => void>();
  node.port.onmessage = ({ data }: MessageEvent<FxResponse>) => {
    for (const listener of listeners) listener(data.meter);
  };
  const send = (message: FxRequest) => node.port.postMessage(message);
  const change = (slot: FxSlot) => {
    current = {
      ...current,
      chain: current.chain.map((other) =>
        other.id === slot.id ? slot : other,
      ),
    };
  };

  return {
    input: node,
    output: node,
    get rig() {
      return current;
    },
    setRig(next) {
      current = parseRig(next);
      send({ type: "rig", rig: current });
    },
    setParam(slotId, paramId, value) {
      const slot = current.chain.find(({ id }) => id === slotId);
      const param = slot && fxParam(slot.type, paramId);
      if (!slot || !param) return;
      const clamped = clampFxParam(param, value);
      change({
        ...slot,
        params: { ...slot.params, [paramId]: clamped },
      } as FxSlot);
      send({ type: "param", slot: slotId, param: paramId, value: clamped });
    },
    setEnabled(slotId, enabled) {
      const slot = current.chain.find(({ id }) => id === slotId);
      if (!slot) return;
      change({ ...slot, enabled });
      send({ type: "enabled", slot: slotId, enabled });
    },
    setTempo(bpm) {
      current = { ...current, tempo: clampTempo(bpm) };
      send({ type: "tempo", tempo: current.tempo });
    },
    setInputGain(db) {
      send({ type: "gain", gain: dbToGain(db) });
    },
    setImpulse(impulse) {
      send({
        type: "impulse",
        samples:
          impulse &&
          prepareImpulse(
            impulse.getChannelData(0),
            impulse.sampleRate,
            context.sampleRate,
          ),
      });
    },
    onMeter(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reset() {
      send({ type: "reset" });
    },
    dispose() {
      send({ type: "dispose" });
      listeners.clear();
      node.port.onmessage = null;
      node.disconnect();
    },
  };
}
