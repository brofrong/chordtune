import type { RigMeter } from "../fx/dsp/engine";
import type { FxParamValue } from "../fx/modules";
import type { Rig } from "../fx/rig";

export const FX_PROCESSOR_NAME = "chordtune-fx";
export const FX_METER_HZ = 30;

export type FxProcessorOptions = { rig: Rig; stereo: boolean; gain: number };

export type FxRequest =
  | { type: "rig"; rig: Rig }
  | { type: "param"; slot: string; param: string; value: FxParamValue }
  | { type: "enabled"; slot: string; enabled: boolean }
  | { type: "tempo"; tempo: number }
  | { type: "gain"; gain: number }
  | { type: "impulse"; samples: Float32Array | null }
  | { type: "reset" }
  | { type: "dispose" };

export type FxResponse = { type: "meter"; meter: RigMeter };
