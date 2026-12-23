/// <reference lib="webworker" />

import { createListener, type Listener } from "../follow";
import type { FollowRequest, FollowResponse } from "./follow-protocol";

declare const self: DedicatedWorkerGlobalScope;

let listener: Listener | null = null;

self.onmessage = (event: MessageEvent<FollowRequest>) => {
  const message = event.data;
  if (message.type === "init") {
    const current = createListener(message.sampleRate, message.options);
    listener = current;
    message.port.onmessage = (chunk: MessageEvent<Float32Array>) => {
      for (const state of current.push(chunk.data)) {
        const response: FollowResponse = { type: "state", state };
        self.postMessage(response);
      }
    };
    return;
  }
  if (message.type === "seek") {
    listener?.seek(message.eventId);
  } else {
    listener?.reset();
  }
};
