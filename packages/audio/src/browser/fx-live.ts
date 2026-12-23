import type { RigNode } from "./fx-node";

export type LiveInputErrorCode =
  "unsupported" | "permission-denied" | "no-device" | "unknown";

export class LiveInputError extends Error {
  constructor(
    readonly code: LiveInputErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "LiveInputError";
  }
}

export type LiveDevice = {
  id: string;
  /** Empty until the player has allowed the microphone once. */
  label: string;
  kind: LiveDeviceKind;
};
export type LiveDeviceKind = "instrument" | "microphone";

/** All in milliseconds. What the browser does not tell is left out of the total. */
export type LiveLatency = {
  /** The interface's own buffer, null when the browser keeps it to itself. */
  input: number | null;
  /** One block of the audio thread. */
  block: number;
  /** From the graph to the driver. */
  base: number;
  /** From the driver to the speakers, null in Safari. */
  output: number | null;
  total: number;
};

export type OpenLiveInputOptions = {
  /** From `listLiveInputs`, the system's default when missing. */
  deviceId?: string;
  /** Which socket of the interface, from 0: guitars often go into the second one. */
  channel?: number;
  /** Play into this context instead of one of its own. */
  context?: AudioContext;
  /** The interface was unplugged or the permission taken back. */
  onEnded?: () => void;
};

export type LiveInput = {
  readonly context: AudioContext;
  readonly device: LiveDevice;
  /** How many channels the device gives; `setChannel` takes less than this. */
  readonly channels: number;
  /** The guitar alone, mono, also while muted: for a tuner or a level meter. */
  readonly source: AudioNode;
  /** An open microphone next to speakers: it started muted, or it would howl. */
  readonly feedbackRisk: boolean;
  readonly muted: boolean;
  /**
   * Loudest sample of every socket in the last few hundredths of a second, also of those not
   * chosen: shows where the guitar is plugged in.
   */
  peaks(): number[];
  /** Play through a rig to the speakers, in place of the rig connected before. */
  connect(rig: RigNode): void;
  setMuted(muted: boolean): void;
  setChannel(channel: number): void;
  /** Worth reading again after a second: browsers settle it only once sound is running. */
  latency(): LiveLatency;
  stop(): void;
};

const MUTE_SEC = 0.02;
const MOST_CHANNELS = 32;
/** Sockets watched by `peaks`: an interface with more has its instrument sockets first. */
const WATCHED_CHANNELS = 8;
const PEAK_WINDOW = 2048;

// A label like "Microphone (Scarlett Solo USB)" is an interface, so these are looked at first.
const INSTRUMENT =
  /usb audio|codec|audio interface|scarlett|focusrite|clarett|steinberg|yamaha|\bur\d|behringer|umc\d|phoria|presonus|audiobox|m-audio|m-track|motu|audient|\bevo\b|irig|ik multimedia|apogee|universal audio|apollo|\bvolt\b|zoom|line ?6|helix|\bpod\b|\bboss\b|katana|roland|tascam|komplete|native instruments|\bssl\b|arturia|minifuse|\brme\b|babyface|fireface|fender|mustang|hotone|valeton|nux|mooer|line[- ]?in|instrument|guitar|гитар|линейн/i;
const HEADPHONES =
  /headphone|headset|earphone|airpods|\bbuds|наушник|гарнитур/i;

export function liveDeviceKind(label: string): LiveDeviceKind {
  return INSTRUMENT.test(label) ? "instrument" : "microphone";
}

/**
 * Would the speakers get back into the input? Anything unknown counts as yes: turning the sound
 * on by hand costs a tap, a howl costs ears. `outputLabel` is null when the browser hides it.
 */
export function hasFeedbackRisk(
  inputLabel: string,
  outputLabel: string | null,
): boolean {
  return (
    liveDeviceKind(inputLabel) === "microphone" &&
    !(outputLabel !== null && HEADPHONES.test(outputLabel))
  );
}

export async function listLiveInputs(): Promise<LiveDevice[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter(({ kind, deviceId }) => kind === "audioinput" && deviceId)
    .map(({ deviceId, label }) => ({
      id: deviceId,
      label,
      kind: liveDeviceKind(label),
    }));
}

async function outputLabel(): Promise<string | null> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const outputs = devices.filter(({ kind }) => kind === "audiooutput");
  const used =
    outputs.find(({ deviceId }) => deviceId === "default") ?? outputs[0];
  return used?.label || null;
}

/**
 * Opens a guitar plugged into an audio interface, or a microphone, with every "improvement" for
 * calls switched off. Call it from a tap: browsers start sound only then.
 */
export async function openLiveInput({
  deviceId,
  channel = 0,
  context: shared,
  onEnded,
}: OpenLiveInputOptions = {}): Promise<LiveInput> {
  if (
    typeof window === "undefined" ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof AudioWorkletNode === "undefined"
  ) {
    throw new LiveInputError("unsupported");
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: Math.max(2, channel + 1) },
        // Chromium takes this as the wanted size of the capture buffer; others skip it.
        ...({ latency: { ideal: 0 } } as MediaTrackConstraints),
      },
    });
  } catch (error) {
    throw toLiveInputError(error);
  }

  const context = shared ?? new AudioContext({ latencyHint: "interactive" });
  const track = stream.getAudioTracks()[0];
  const release = () => {
    track.removeEventListener("ended", ended);
    for (const each of stream.getTracks()) each.stop();
    if (!shared && context.state !== "closed") void context.close();
  };
  const ended = () => onEnded?.();
  track.addEventListener("ended", ended);

  try {
    if (context.state !== "running") await context.resume();
    const settings: MediaTrackSettings & { latency?: number } =
      track.getSettings();
    const channels = Math.min(
      MOST_CHANNELS,
      Math.max(1, settings.channelCount ?? 1),
    );
    const feedbackRisk = hasFeedbackRisk(track.label, await outputLabel());

    const microphone = context.createMediaStreamSource(stream);
    const sockets = context.createChannelSplitter(channels);
    microphone.connect(sockets);
    const source = context.createGain();
    source.channelCount = 1;
    source.channelCountMode = "explicit";
    const monitor = context.createGain();
    monitor.gain.value = feedbackRisk ? 0 : 1;
    monitor.connect(context.destination);

    const watchers = Array.from(
      { length: Math.min(channels, WATCHED_CHANNELS) },
      (_, index) => {
        const watcher = context.createAnalyser();
        watcher.fftSize = PEAK_WINDOW;
        sockets.connect(watcher, index);
        return watcher;
      },
    );
    const heard = new Float32Array(PEAK_WINDOW);

    let socket = -1;
    const setChannel = (next: number) => {
      const wanted = Math.min(channels - 1, Math.max(0, Math.trunc(next) || 0));
      if (wanted === socket) return;
      if (socket >= 0) sockets.disconnect(source);
      sockets.connect(source, wanted);
      socket = wanted;
    };
    setChannel(channel);

    let muted = feedbackRisk;
    let connected: RigNode | null = null;
    const disconnect = () => {
      if (!connected) return;
      source.disconnect(connected.input);
      try {
        connected.output.disconnect(monitor);
      } catch {
        // The rig was disposed of first and has let go of everything already.
      }
      connected = null;
    };

    return {
      context,
      device: {
        id: settings.deviceId ?? deviceId ?? "",
        label: track.label,
        kind: liveDeviceKind(track.label),
      },
      channels,
      source,
      feedbackRisk,
      peaks() {
        return watchers.map((watcher) => {
          watcher.getFloatTimeDomainData(heard);
          let peak = 0;
          for (const x of heard) peak = Math.max(peak, x, -x);
          return peak;
        });
      },
      get muted() {
        return muted;
      },
      connect(rig) {
        disconnect();
        source.connect(rig.input);
        rig.output.connect(monitor);
        connected = rig;
      },
      setMuted(next) {
        muted = next;
        monitor.gain.setTargetAtTime(
          next ? 0 : 1,
          context.currentTime,
          MUTE_SEC / 3,
        );
      },
      setChannel,
      latency() {
        const input =
          typeof settings.latency === "number" ? settings.latency * 1000 : null;
        const block = (128 / context.sampleRate) * 1000;
        const base = (context.baseLatency || 0) * 1000;
        const output =
          typeof context.outputLatency === "number"
            ? context.outputLatency * 1000
            : null;
        return {
          input,
          block,
          base,
          output,
          total: (input ?? 0) + block + base + (output ?? 0),
        };
      },
      stop() {
        disconnect();
        microphone.disconnect();
        sockets.disconnect();
        source.disconnect();
        monitor.disconnect();
        release();
      },
    };
  } catch (error) {
    release();
    throw toLiveInputError(error);
  }
}

function toLiveInputError(error: unknown): LiveInputError {
  if (error instanceof LiveInputError) return error;
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return new LiveInputError("permission-denied");
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return new LiveInputError("no-device");
  }
  return new LiveInputError(
    "unknown",
    error instanceof Error ? error.message : String(error),
  );
}
