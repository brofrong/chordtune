import type { FollowerOptions, FollowState } from "../follow";
import { CAPTURE_PROCESSOR_NAME, loadCapture } from "./capture-worklet";
import type { FollowRequest, FollowResponse } from "./follow-protocol";
import { TunerError } from "./session";

export type StartFollowingOptions = FollowerOptions & {
  /** Called 20–25 times a second, and at once when the event or the status changes. */
  onState: (state: FollowState) => void;
  /** Listen to a guitar that is already open instead of asking for the microphone again. */
  source?: AudioNode;
};

export type FollowSession = {
  readonly sampleRate: number;
  /** The user picked a place by hand: go on from there. */
  seek(eventId: number): void;
  reset(): void;
  stop(): void;
};

/**
 * Opens the microphone, or takes a guitar that is already open, and follows the player through
 * `events`. Must be called from a user gesture; rejects with a `TunerError` like the tuner does.
 */
export async function startFollowing({
  onState,
  source: given,
  ...options
}: StartFollowingOptions): Promise<FollowSession> {
  if (
    typeof window === "undefined" ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof AudioWorkletNode === "undefined"
  ) {
    throw new TunerError("unsupported");
  }

  let stream: MediaStream | null = null;
  try {
    // Phones "clean up" a guitar as if it were noise behind a voice.
    stream = given
      ? null
      : await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
          },
        });
  } catch (error) {
    throw captureError(error);
  }

  const context =
    (given?.context as AudioContext | undefined) ??
    new AudioContext({ latencyHint: "interactive" });
  let capture: AudioWorkletNode | null = null;
  const worker = new Worker(new URL("./follow-worker.ts", import.meta.url), {
    type: "module",
  });
  const send = (message: FollowRequest, transfer: Transferable[] = []) =>
    worker.postMessage(message, transfer);

  const stop = () => {
    for (const track of stream?.getTracks() ?? []) {
      track.stop();
    }
    if (capture) {
      given?.disconnect(capture);
      capture.disconnect();
      capture = null;
    }
    worker.terminate();
    if (!given && context.state !== "closed") {
      void context.close();
    }
  };

  try {
    await loadCapture(context);
    if (context.state === "suspended") {
      await context.resume();
    }
    const source = given ?? context.createMediaStreamSource(stream!);
    capture = new AudioWorkletNode(context, CAPTURE_PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    source.connect(capture);
    // Nothing is written to the output; the connection only keeps the node in the render graph.
    capture.connect(context.destination);

    const channel = new MessageChannel();
    capture.port.postMessage({ port: channel.port1 }, [channel.port1]);
    worker.onmessage = (event: MessageEvent<FollowResponse>) => {
      onState(event.data.state);
    };
    send(
      {
        type: "init",
        sampleRate: context.sampleRate,
        options,
        port: channel.port2,
      },
      [channel.port2],
    );
  } catch (error) {
    stop();
    throw captureError(error);
  }

  return {
    sampleRate: context.sampleRate,
    seek: (eventId) => send({ type: "seek", eventId }),
    reset: () => send({ type: "reset" }),
    stop,
  };
}

function captureError(error: unknown): TunerError {
  if (error instanceof TunerError) {
    return error;
  }
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return new TunerError("permission-denied");
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return new TunerError("no-device");
  }
  return new TunerError(
    "unknown",
    error instanceof Error ? error.message : String(error),
  );
}
