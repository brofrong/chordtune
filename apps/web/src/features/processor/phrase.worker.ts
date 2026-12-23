/// <reference lib="webworker" />

import { DEMO_TRACKS } from "@chordtune/audio";

import { type PhraseRequest, type PhraseResponse, toLoop } from "./phrases";

declare const self: DedicatedWorkerGlobalScope;

// Half a second of work on a computer and more on a phone: too long for the page to stand still.
self.onmessage = ({ data }: MessageEvent<PhraseRequest>) => {
  const loop: PhraseResponse = toLoop(
    DEMO_TRACKS[data.phrase](data.sampleRate),
    data.phrase,
    data.sampleRate,
  );
  self.postMessage(loop, [loop.buffer]);
};
