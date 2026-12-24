/// <reference lib="webworker" />

import { DEMO_TRACKS } from "@chordtune/audio";
import { loadInstruments } from "@chordtune/audio/band-sounds";

import { type PhraseRequest, type PhraseResponse, toLoop } from "./phrases";

declare const self: DedicatedWorkerGlobalScope;

// Half a second of work on a computer and more on a phone: too long for the page to stand still.
self.onmessage = async ({ data }: MessageEvent<PhraseRequest>) => {
  // The input of the chain gets what a pickup gives: a recorded string, with no amp yet.
  const sound = data.phrase === "bass" ? "bass" : "electric";
  const instrument = (await loadInstruments(new Set([sound]))).get(sound);
  const loop: PhraseResponse = toLoop(
    DEMO_TRACKS[data.phrase](data.sampleRate, instrument),
    data.phrase,
    data.sampleRate,
  );
  self.postMessage(loop, [loop.buffer]);
};
