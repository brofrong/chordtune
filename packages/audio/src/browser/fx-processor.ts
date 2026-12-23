/**
 * The engine on the audio thread. This file never reaches the app as it is: `fx-build.ts` bundles
 * it with the engine into `fx-worklet.generated.ts`. Run that after changing either.
 */
import { RigEngine, type RigMeter } from "../fx/dsp/engine";
import {
  FX_METER_HZ,
  FX_PROCESSOR_NAME,
  type FxProcessorOptions,
  type FxRequest,
  type FxResponse,
} from "./fx-protocol";

// The worklet scope is missing from the DOM library.
declare const sampleRate: number;
declare const registerProcessor: (name: string, processor: unknown) => void;
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

const LONGEST_BLOCK = 4096;

class FxProcessor extends AudioWorkletProcessor {
  private readonly engine: RigEngine;
  private readonly silence = new Float32Array(LONGEST_BLOCK);
  private readonly meter: RigMeter = {
    input: 0,
    output: 0,
    gateOpen: null,
    limiting: 0,
  };
  private readonly meterEvery = Math.round(sampleRate / FX_METER_HZ);
  private untilMeter = this.meterEvery;
  private alive = true;

  constructor({ processorOptions }: { processorOptions: FxProcessorOptions }) {
    super();
    const { rig, stereo, gain } = processorOptions;
    this.engine = new RigEngine(sampleRate, rig, { stereo });
    this.engine.setInputGain(gain);
    this.port.onmessage = ({ data }: MessageEvent<FxRequest>) =>
      this.obey(data);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0];
    // Without a source there are no channels, but echoes still have to ring out.
    const input = inputs[0][0] ?? this.silence;
    this.engine.process(
      input,
      inputs[0][1] ?? null,
      left,
      right ?? null,
      left.length,
    );
    this.untilMeter -= left.length;
    if (this.untilMeter <= 0) {
      this.untilMeter += this.meterEvery;
      const message: FxResponse = {
        type: "meter",
        meter: this.engine.readMeter(this.meter),
      };
      this.port.postMessage(message);
    }
    return this.alive;
  }

  private obey(message: FxRequest) {
    switch (message.type) {
      case "rig":
        return this.engine.setRig(message.rig);
      case "param":
        return this.engine.setParam(message.slot, message.param, message.value);
      case "enabled":
        return this.engine.setEnabled(message.slot, message.enabled);
      case "tempo":
        return this.engine.setTempo(message.tempo);
      case "gain":
        return this.engine.setInputGain(message.gain);
      case "impulse":
        return this.engine.setImpulse(message.samples);
      case "reset":
        return this.engine.reset();
      case "dispose":
        this.alive = false;
    }
  }
}

registerProcessor(FX_PROCESSOR_NAME, FxProcessor);
