import type { AnalyzerSettings, TunerFrame } from "../analyzer";
import { CAPTURE_PROCESSOR_NAME, captureWorkletUrl } from "./capture-worklet";
import type { WorkerRequest, WorkerResponse } from "./protocol";

export type TunerErrorCode =
  | "unsupported"
  | "permission-denied"
  | "no-device"
  /** The browser starts no sound before the first tap or key; ask again after one. */
  | "needs-gesture"
  | "unknown";

const RESUME_TIMEOUT_MS = 1000;

export class TunerError extends Error {
  constructor(
    readonly code: TunerErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "TunerError";
  }
}

export type TunerSession = {
  readonly sampleRate: number;
  update(settings: AnalyzerSettings): void;
  stop(): void;
};

export type StartTunerOptions = {
  settings: AnalyzerSettings;
  onFrame: (frame: TunerFrame) => void;
  /** Listen to a guitar that is already open instead of asking for the microphone again. */
  source?: AudioNode;
  /** The microphone went away by itself: unplugged, or taken back by the system. */
  onEnd?: () => void;
};

const loaded = new WeakSet<BaseAudioContext>();

/** A context that lives on after the tuner must not register the same processor twice. */
async function loadCapture(context: BaseAudioContext, url: string) {
  if (loaded.has(context)) return;
  await context.audioWorklet.addModule(url);
  loaded.add(context);
}

export async function startTunerSession({
  settings,
  onFrame,
  source: given,
  onEnd,
}: StartTunerOptions): Promise<TunerSession> {
  if (
    typeof window === "undefined" ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof AudioWorkletNode === "undefined"
  ) {
    throw new TunerError("unsupported");
  }

  let stream: MediaStream | null = null;
  try {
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
    throw toTunerError(error);
  }

  const context =
    (given?.context as AudioContext | undefined) ??
    new AudioContext({ latencyHint: "interactive" });
  let capture: AudioWorkletNode | null = null;
  const worker = new Worker(new URL("./tuner.worker.ts", import.meta.url), {
    type: "module",
  });
  const workletUrl = captureWorkletUrl();

  const stop = () => {
    for (const track of stream?.getTracks() ?? []) {
      track.stop();
    }
    if (capture) {
      given?.disconnect(capture);
      capture.disconnect();
    }
    worker.terminate();
    URL.revokeObjectURL(workletUrl);
    if (!given && context.state !== "closed") {
      void context.close();
    }
  };

  try {
    await loadCapture(context, workletUrl);
    if (context.state === "suspended") {
      // Without a gesture the promise stays pending instead of failing.
      await Promise.race([
        context.resume(),
        new Promise((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS)),
      ]);
      // Typed as if resume() could not have changed it.
      if ((context.state as AudioContextState) !== "running") {
        throw new TunerError("needs-gesture");
      }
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

    for (const track of stream?.getTracks() ?? []) {
      track.onended = () => {
        stop();
        onEnd?.();
      };
    }

    const channel = new MessageChannel();
    capture.port.postMessage({ port: channel.port1 }, [channel.port1]);

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      onFrame(event.data.frame);
    };
    const init: WorkerRequest = {
      type: "init",
      sampleRate: context.sampleRate,
      settings,
      port: channel.port2,
    };
    worker.postMessage(init, [channel.port2]);
  } catch (error) {
    stop();
    throw toTunerError(error);
  }

  return {
    sampleRate: context.sampleRate,
    update(next) {
      const message: WorkerRequest = { type: "settings", settings: next };
      worker.postMessage(message);
    },
    stop,
  };
}

function toTunerError(error: unknown): TunerError {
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
