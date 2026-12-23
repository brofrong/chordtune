import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

import type { Rig } from "../fx/rig";
import { bundleFxWorklet } from "./fx-build";
import { hasFeedbackRisk, liveDeviceKind } from "./fx-live";
import type { FxProcessorOptions, FxRequest, FxResponse } from "./fx-protocol";
import { FX_WORKLET_HASH, FX_WORKLET_SOURCE } from "./fx-worklet.generated";

type FxProcessorClass = new (options: {
  processorOptions: FxProcessorOptions;
}) => { process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean };

describe("effects worklet", () => {
  test("is bundled from the current sources, else run fx-build.ts", async () => {
    expect((await bundleFxWorklet()).hash).toBe(FX_WORKLET_HASH);
  });

  test("runs in a scope that only has what a worklet has", () => {
    let Processor: FxProcessorClass | undefined;
    const port: {
      onmessage: ((event: { data: FxRequest }) => void) | null;
      sent: FxResponse[];
    } = { onmessage: null, sent: [] };
    runInNewContext(FX_WORKLET_SOURCE, {
      sampleRate: 48000,
      registerProcessor: (_: string, processor: FxProcessorClass) => {
        Processor = processor;
      },
      AudioWorkletProcessor: class {
        port = {
          set onmessage(listener: (event: { data: FxRequest }) => void) {
            port.onmessage = listener;
          },
          postMessage: (message: FxResponse) => port.sent.push(message),
        };
      },
    });
    const rig: Rig = { version: 1, tempo: 120, chain: [] };
    const processor = new Processor!({
      processorOptions: { rig, stereo: false, gain: 1 },
    });
    const input = new Float32Array(128).fill(0.25);
    const output = [new Float32Array(128), new Float32Array(128)];
    for (let i = 0; i < 20; i++) {
      expect(processor.process([[input]], [output])).toBe(true);
    }
    expect(output[1][5]).toBe(0.25);
    expect(port.sent[0].meter.input).toBe(0.25);
    // Nothing connected.
    processor.process([[]], [output]);
    expect(output[0][5]).toBe(0);
    port.onmessage?.({ data: { type: "dispose" } });
    expect(processor.process([[]], [output])).toBe(false);
  });
});

describe("feedback protection", () => {
  test("tells interfaces from microphones", () => {
    for (const label of [
      "Scarlett Solo USB",
      "Microphone (USB Audio CODEC)",
      "Analogue 1 + 2 (Focusrite USB Audio)",
      "iRig HD 2",
    ]) {
      expect(liveDeviceKind(label)).toBe("instrument");
    }
    for (const label of [
      "",
      "MacBook Pro Microphone (Built-in)",
      "iPhone Microphone",
      "Микрофон (Realtek)",
      "FaceTime HD Camera",
      "AirPods Pro",
    ]) {
      expect(liveDeviceKind(label)).toBe("microphone");
    }
  });

  test("an open microphone starts muted unless headphones are on", () => {
    const mic = "MacBook Pro Microphone (Built-in)";
    expect(hasFeedbackRisk(mic, "MacBook Pro Speakers (Built-in)")).toBe(true);
    expect(hasFeedbackRisk(mic, null)).toBe(true);
    expect(hasFeedbackRisk(mic, "External Headphones")).toBe(false);
    expect(hasFeedbackRisk("Scarlett 2i2 USB", null)).toBe(false);
  });
});
