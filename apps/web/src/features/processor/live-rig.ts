import {
  type AnalyzerSettings,
  createSlot,
  type FxSlot,
  type Rig,
  type TunerFrame,
} from "@chordtune/audio";
import {
  createRigNode,
  getAudioContext,
  hasFeedbackRisk,
  listLiveInputs,
  type LiveDevice,
  type LiveInput,
  LiveInputError,
  openLiveInput,
  type RigNode,
  startTunerSession,
  type TunerSession,
} from "@chordtune/audio/browser";

import { loadSound, type SoundFile, storeSound } from "./file-store";
import {
  calibrate as workOut,
  DEFAULT_INPUT_GEAR,
  type Gear,
  type InputGear,
  inputKey,
  loadGear,
  storeGear,
  toDb,
} from "./gear";
import { createHowlDetector } from "./howl";
import { isLive, liveStore, type MuteReason } from "./live-state";
import {
  levelRecording,
  type Phrase,
  type PhraseId,
  type PhraseRequest,
  type PhraseResponse,
} from "./phrases";
import { rigChanges } from "./tone";

/*
 *   input.source ─┬─────────── guitarGain ─┐
 *                 │                         ├─ rig ─ volume ─ speakers
 *                 │  phrase ─── phraseGain ─┘
 *                 └─ clean ─ tuner, the ear that follows the song
 *
 * One graph for the whole visit, held by this module and not by a page: moving around the site
 * must not cut the guitar. It lives in the site's own context, where the band plays too.
 */

const FADE_SEC = 0.02;
/** Interfaces start with a thump; it is over by then. */
const OPEN_AFTER_SEC = 0.12;
/** Echoes ring out before the engine is put to sleep. */
const SLEEP_AFTER_MS = 6000;
const INPUT_GATE = "input-gate";
const LATENCY_EVERY_MS = 3000;
const LISTEN_EVERY_MS = 40;
/** A signal this strong on one socket, and this much stronger than on the chosen one. */
const GUITAR_PEAK = 0.02;
const OTHER_SOCKET_RATIO = 8;

type Graph = {
  context: AudioContext;
  node: RigNode;
  guitar: GainNode;
  /** The guitar before the effects, at the level hard strums should have, heard or not. */
  clean: GainNode;
  phrases: GainNode;
  volume: GainNode;
};
type SinkContext = AudioContext & {
  setSinkId?: (id: string) => Promise<void>;
};

export type Levels = {
  /** After the input gain, 1 is full scale. */
  input: number;
  output: number;
  /** The interface itself is overloaded: nothing on this page can repair that. */
  clipped: boolean;
  limiting: number;
};

const { get, set } = liveStore;

let gear: Gear | null = null;
let graph: Graph | null = null;
let building: Promise<Graph> | null = null;
let input: LiveInput | null = null;
/** Moves on with every start and stop, so that a slow answer to an old question is dropped. */
let attempt = 0;
let wanted: Rig = { version: 1, tempo: 120, chain: [] };
let sent: Rig | null = null;
/** What silences the guitar once it is tuned. */
let afterTuning: MuteReason | null = null;
/** The tuner opened last: an earlier one that closes late must not bring the sound back. */
let tuning = 0;
let playing: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
let phraseAttempt = 0;
let calibration = 0;
let sleepTimer: ReturnType<typeof setTimeout> | undefined;
let latencyTimer: ReturnType<typeof setInterval> | undefined;
let socketTimer: ReturnType<typeof setInterval> | undefined;
let wakeLock: WakeLockSentinel | null = null;
const loops = new Map<string, AudioBuffer>();
let recording: SoundFile | null = null;
/** Everything the browser lists, with the aliases that the menu leaves out. */
let listed: readonly LiveDevice[] = [];
const meter = { output: 0, input: 0, limiting: 0, at: 0 };

const gearNow = (): Gear => (gear ??= loadGear());

function saveGear(patch: Partial<Gear>) {
  gear = { ...gearNow(), ...patch };
  storeGear(gear);
}

/** Fills the panel with what was chosen last time, before anything is switched on. */
export function wakeLiveRig() {
  if (gear) return;
  const { volume, outputId } = gearNow();
  set({ volume, outputId });
  void refreshDevices();
  void loadSound("cabinet").then((cabinet) => {
    if (cabinet && !get().cabinet) set({ cabinet });
  });
  void loadSound("recording").then((file) => {
    recording ??= file;
  });
}

// ---- The graph ----

/** Has to be called right in a tap: browsers let sound start only from there. */
function openGraph(): Promise<Graph> {
  clearTimeout(sleepTimer);
  if (graph) {
    const ready = graph;
    // The same connection made twice is still one.
    ready.volume.connect(ready.context.destination);
    return ready.context.state === "running"
      ? Promise.resolve(ready)
      : ready.context.resume().then(() => ready);
  }
  building ??= buildGraph().catch((error: unknown) => {
    building = null;
    throw error;
  });
  return building;
}

async function buildGraph(): Promise<Graph> {
  if (
    typeof AudioContext === "undefined" ||
    typeof AudioWorkletNode === "undefined"
  ) {
    throw new LiveInputError("unsupported");
  }
  const context = await getAudioContext();
  if (!context) throw new LiveInputError("unsupported");
  let built: RigNode | null = null;
  try {
    const node = await createRigNode(context, engineRig());
    built = node;
    sent = engineRig();
    const clean = context.createGain();
    const guitar = context.createGain();
    guitar.gain.value = 0;
    guitar.connect(node.input);
    const phrases = context.createGain();
    phrases.connect(node.input);
    const volume = context.createGain();
    volume.gain.value = loudness(gearNow().volume);
    node.output.connect(volume);
    volume.connect(context.destination);
    const howls = createHowlDetector();
    node.onMeter(({ input: before, output, limiting }) => {
      meter.input = before;
      meter.output = output;
      meter.limiting = limiting;
      meter.at = performance.now();
      const state = get();
      if (
        howls({ output, limiting }, meter.at) &&
        state.input === "on" &&
        !state.muted &&
        !state.phrase &&
        state.device?.kind === "microphone"
      ) {
        mute("howl");
      }
    });
    const cabinet = get().cabinet ?? (await loadSound("cabinet"));
    if (cabinet) node.setImpulse(toBuffer(context, cabinet));
    graph = { context, node, guitar, clean, phrases, volume };
    await sendTo(gearNow().outputId);
    syncRig();
    return graph;
  } catch (error) {
    built?.dispose();
    throw error;
  }
}

/** Loudness goes with the square: half of the knob is half as loud to the ear. */
const loudness = (volume: number) => volume * volume;

function glide(param: AudioParam, to: number, afterSec = 0) {
  const now = graph!.context.currentTime;
  // Not a ramp: cancelling one halfway jumps back to where it began.
  param.cancelScheduledValues(now);
  param.setTargetAtTime(to, now + afterSec, FADE_SEC / 4);
}

/**
 * With nothing playing the engine would go on computing silence and drain a phone. Off the
 * speakers it stands still; the context itself may be playing the band.
 */
function sleepWhenIdle() {
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => {
    const state = get();
    if (graph && !isLive(state) && state.input !== "starting" && !playing) {
      graph.volume.disconnect();
    }
  }, SLEEP_AFTER_MS);
}

// ---- The tone ----

/** The player's gate goes in front of the chain, so it cleans any preset. */
function engineRig(): Rig {
  const { gear: mine, phrase } = get();
  const gate = createSlot(
    "gate",
    { threshold: mine.gateDb, release: 180, range: 60 },
    { id: INPUT_GATE, enabled: mine.gate && !phrase },
  ) as FxSlot;
  return { ...wanted, chain: [gate, ...wanted.chain] };
}

function syncRig() {
  if (!graph) return;
  const { node } = graph;
  const next = engineRig();
  const changes = sent && rigChanges(sent, next);
  sent = next;
  if (!changes) {
    node.setRig(next);
  } else {
    for (const change of changes) {
      if (change.type === "param") {
        node.setParam(change.slot, change.param, change.value);
      } else if (change.type === "enabled") {
        node.setEnabled(change.slot, change.enabled);
      } else {
        node.setTempo(change.tempo);
      }
    }
  }
  const { phrase, gear: mine } = get();
  node.setInputGain(phrase ? 0 : mine.gainDb);
  glide(graph.clean.gain, 10 ** (mine.gainDb / 20));
}

/** The rig heard from now on, live or later. */
export function playThrough(rig: Rig) {
  wanted = rig;
  syncRig();
}

// ---- The guitar ----

function gearFor(device: LiveDevice, channel: number): InputGear {
  return (
    gearNow().inputs[inputKey(device.label, channel)] ?? {
      ...DEFAULT_INPUT_GEAR,
      // A microphone brings its own preamp, and more of it would only howl.
      ...(device.kind === "microphone" && { gainDb: 0 }),
    }
  );
}

const PSEUDO_DEVICES = new Set(["default", "communications"]);

/** Chrome lists the default device twice, the second time under its own name. */
const realDevices = (devices: readonly LiveDevice[]) => {
  const real = devices.filter(({ id }) => !PSEUDO_DEVICES.has(id));
  return real.length > 0 ? real : devices;
};

async function refreshDevices() {
  if (typeof navigator === "undefined" || !navigator.mediaDevices) return;
  listed = await listLiveInputs();
  const devices = realDevices(listed);
  const canChoose =
    typeof AudioContext !== "undefined" &&
    "setSinkId" in AudioContext.prototype;
  const outputs = canChoose
    ? (await navigator.mediaDevices.enumerateDevices())
        .filter(
          ({ kind, deviceId, label }) =>
            kind === "audiooutput" &&
            label &&
            deviceId &&
            !PSEUDO_DEVICES.has(deviceId),
        )
        .map(({ deviceId, label }) => ({ id: deviceId, label }))
    : [];
  set({ devices, outputs });
}

async function outputLabel(): Promise<string | null> {
  const outputs = (await navigator.mediaDevices.enumerateDevices()).filter(
    ({ kind }) => kind === "audiooutput",
  );
  const { outputId } = get();
  const used =
    outputs.find(({ deviceId }) => deviceId === (outputId ?? "default")) ??
    outputs[0];
  return used?.label || null;
}

async function open(context: AudioContext, deviceId?: string) {
  const live = await openLiveInput({
    context,
    deviceId,
    channel: gearNow().channel ?? 0,
    onEnded: () => {
      if (input === live) void unplugged();
    },
  });
  return live;
}

/** The input of last time; without one, an interface is taken before a built-in microphone. */
async function openBest(context: AudioContext): Promise<LiveInput> {
  const { deviceId, deviceLabel } = gearNow();
  const before = realDevices(await listLiveInputs());
  const known =
    before.find(({ id }) => id === deviceId) ??
    before.find(({ label }) => label !== "" && label === deviceLabel);
  const id = known?.id ?? deviceId ?? undefined;
  let live: LiveInput;
  try {
    live = await open(context, id);
  } catch (error) {
    const gone =
      error instanceof LiveInputError && error.code === "no-device" && id;
    if (!gone) throw error;
    live = await open(context);
  }
  if (id || live.device.kind === "instrument") return live;
  const better = realDevices(await listLiveInputs()).find(
    ({ kind, id: other }) => kind === "instrument" && other !== live.device.id,
  );
  if (!better) return live;
  try {
    const instrument = await open(context, better.id);
    live.stop();
    return instrument;
  } catch {
    return live;
  }
}

let starting: Promise<void> | null = null;

/** Call from a tap. Never throws: what went wrong is in the state. */
export function startGuitar(
  options: { keepMuted?: MuteReason | null } = {},
): Promise<void> {
  if (get().input === "on") return Promise.resolve();
  if (get().input === "starting" && starting) return starting;
  const start = openGuitarInput(options.keepMuted ?? null);
  starting = start;
  return start;
}

async function openGuitarInput(keepMuted: MuteReason | null) {
  const mine = ++attempt;
  set({ input: "starting", error: null, calibrated: null });
  const opening = openGraph();
  setAudioSession("play-and-record");
  let live: LiveInput | null = null;
  try {
    const { context, guitar, clean } = await opening;
    live = await openBest(context);
    if (mine !== attempt) {
      live.stop();
      return;
    }
    await refreshDevices();
    const risk = hasFeedbackRisk(live.device.label, await outputLabel());
    if (mine !== attempt) {
      live.stop();
      return;
    }
    input = live;
    live.source.connect(guitar);
    live.source.connect(clean);
    const channel = Math.min(live.channels - 1, gearNow().channel ?? 0);
    const device = nameDevice(live.device, get().devices);
    if (get().phrase) stopPhrase();
    if (keepMuted === "tuning" && risk) afterTuning = "speakers";
    set({
      input: "on",
      device,
      channel,
      channels: live.channels,
      gear: gearFor(device, channel),
      muted: keepMuted ?? (risk ? "speakers" : null),
      latency: live.latency(),
    });
    syncRig();
    openGuitar(OPEN_AFTER_SEC);
    watchGuitar();
    void lockScreen();
  } catch (error) {
    live?.stop();
    if (mine !== attempt) return;
    input = null;
    set({
      input: "error",
      error: error instanceof LiveInputError ? error.code : "unknown",
    });
    setAudioSession("auto");
    sleepWhenIdle();
  }
}

/** The name in the list instead of "Default - …". */
const nameDevice = (device: LiveDevice, list: readonly LiveDevice[]) =>
  list.find(({ id }) => id === device.id) ??
  list.find(({ label }) => label && device.label.endsWith(label)) ??
  device;

function openGuitar(afterSec = 0) {
  if (!graph) return;
  const { input: status, muted, phrase } = get();
  const heard = status === "on" && !muted && !phrase;
  glide(graph.guitar.gain, heard ? 1 : 0, heard ? afterSec : 0);
}

function closeInput() {
  const live = input;
  input = null;
  clearInterval(latencyTimer);
  clearInterval(socketTimer);
  calibration++;
  void wakeLock?.release().catch(() => {});
  wakeLock = null;
  if (!live) return;
  if (graph) glide(graph.guitar.gain, 0);
  // Not before the fade is over, or it would end with a click.
  setTimeout(() => live.stop(), FADE_SEC * 1000 * 3);
}

export function stopGuitar() {
  attempt++;
  closeInput();
  set({
    input: "off",
    error: null,
    muted: null,
    latency: null,
    calibrating: null,
  });
  setAudioSession("auto");
  sleepWhenIdle();
}

async function unplugged() {
  closeInput();
  attempt++;
  set({ input: "lost", latency: null, calibrating: null });
  try {
    const { state } = await navigator.permissions.query({
      name: "microphone" as PermissionName,
    });
    if (state === "denied" && get().input === "lost") {
      set({ input: "error", error: "permission-denied" });
    }
  } catch {
    // Firefox does not tell; then it is simply gone.
  }
}

export function setMuted(on: boolean) {
  if (on) {
    mute("you");
  } else {
    set({ muted: null });
    openGuitar();
  }
}

function mute(reason: MuteReason) {
  set({ muted: reason });
  openGuitar();
}

/** While an input is open: is the sound still late as much, and which socket is the guitar in. */
function watchGuitar() {
  clearInterval(latencyTimer);
  latencyTimer = setInterval(() => {
    if (input) set({ latency: input.latency() });
  }, LATENCY_EVERY_MS);
  findSocket();
}

/** Interfaces keep the instrument socket second as often as first: go where the sound is. */
function findSocket() {
  clearInterval(socketTimer);
  if (!input || input.channels < 2 || gearNow().channel !== null) return;
  socketTimer = setInterval(() => {
    const peaks = input?.peaks();
    if (!peaks) return;
    const { channel } = get();
    const loudest = peaks.indexOf(Math.max(...peaks));
    if (peaks[loudest] < GUITAR_PEAK) return;
    if (
      loudest !== channel &&
      peaks[loudest] > (peaks[channel] ?? 0) * OTHER_SOCKET_RATIO
    ) {
      listenTo(loudest);
    }
    clearInterval(socketTimer);
  }, LISTEN_EVERY_MS);
}

function listenTo(channel: number) {
  if (!input || !graph) return;
  const live = input;
  glide(graph.guitar.gain, 0);
  const { device } = get();
  set({ channel, ...(device && { gear: gearFor(device, channel) }) });
  setTimeout(
    () => {
      if (input !== live) return;
      live.setChannel(channel);
      syncRig();
      openGuitar();
    },
    FADE_SEC * 1000 * 2,
  );
}

export function chooseChannel(channel: number) {
  saveGear({ channel });
  clearInterval(socketTimer);
  listenTo(channel);
}

export async function chooseDevice(id: string) {
  const device = get().devices.find((each) => each.id === id);
  if (!device) return;
  saveGear({ deviceId: id, deviceLabel: device.label, channel: null });
  set({ device, channel: 0, channels: 1 });
  if (get().input !== "off") {
    attempt++;
    closeInput();
    set({ input: "off" });
    await startGuitar();
  }
}

export function changeGear(patch: Partial<InputGear>) {
  const { gear: before, device, channel } = get();
  const next = { ...before, ...patch };
  set({ gear: next });
  if (device) {
    saveGear({
      inputs: {
        ...gearNow().inputs,
        [inputKey(device.label, channel)]: next,
      },
    });
  }
  syncRig();
}

/** A second of silence for the gate, a few hard strums for the gain. */
export async function calibrate() {
  if (!input) return;
  if (get().phrase) stopPhrase();
  const mine = ++calibration;
  const stopped = () => mine !== calibration || !input;
  const peak = () => input?.peaks()[get().channel] ?? 0;
  const collect = async (
    ms: number,
    enough: (peaks: number[]) => boolean = () => false,
  ) => {
    const peaks: number[] = [];
    const until = performance.now() + ms;
    while (performance.now() < until && !stopped() && !enough(peaks)) {
      await wait(LISTEN_EVERY_MS);
      peaks.push(peak());
    }
    return peaks;
  };

  set({ calibrating: "silence", calibrated: null });
  await wait(500);
  const silence = await collect(1300);
  if (stopped()) return;
  set({ calibrating: "strum" });
  const quiet = Math.max(...silence, 0.001);
  // Until about a second of loud playing has been heard, however late it starts.
  const strums = await collect(
    9000,
    (peaks) => peaks.filter((each) => each > quiet * 5).length > 28,
  );
  if (stopped()) return;
  const loud = strums.filter((each) => each > quiet * 5);
  const result = workOut(silence, loud.length > 0 ? loud : strums);
  if (result.ok) changeGear(result.gear);
  set({ calibrating: null, calibrated: result.ok ? "done" : result.reason });
}

export function cancelCalibration() {
  calibration++;
  set({ calibrating: null });
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

// ---- The way out ----

async function sendTo(id: string | null) {
  const context = graph?.context as SinkContext | undefined;
  if (!context?.setSinkId) return;
  try {
    await context.setSinkId(id ?? "");
  } catch {
    // The headphones of last time are not here: the system's choice will do.
    set({ outputId: null });
  }
}

export async function chooseOutput(id: string | null) {
  saveGear({ outputId: id });
  set({ outputId: id });
  await sendTo(id);
  await recheckRisk();
}

export function setVolume(volume: number) {
  saveGear({ volume });
  set({ volume });
  if (graph) glide(graph.volume.gain, loudness(volume));
}

/** Headphones pulled out next to an open microphone would howl a moment later. */
async function recheckRisk() {
  const { input: status, muted, device } = get();
  if (status !== "on" || muted || !device) return;
  if (hasFeedbackRisk(device.label, await outputLabel()) && !get().muted) {
    mute("headphones-out");
  }
}

let lastOutput: string | null = null;

async function devicesChanged() {
  await refreshDevices();
  const { input: status, outputs, outputId, device } = get();
  if (outputId && outputs.length > 0) {
    // Back to the chosen one when it returns, to the system's while it is away.
    const here = outputs.some(({ id }) => id === outputId);
    await sendTo(here ? outputId : null);
    if (!here) set({ outputId: null });
  } else if (gearNow().outputId && !outputId) {
    const saved = gearNow().outputId;
    if (outputs.some(({ id }) => id === saved)) {
      set({ outputId: saved });
      await sendTo(saved);
    }
  }
  if (status === "lost") {
    const back = listed.some(
      ({ id, label }) =>
        id === device?.id || (label !== "" && label === device?.label),
    );
    if (back) {
      const { muted } = get();
      await startGuitar({ keepMuted: muted });
    }
    return;
  }
  if (
    status === "on" &&
    input &&
    listed.length > 0 &&
    !listed.some(({ id }) => id === device?.id)
  ) {
    // Some browsers leave the track of a missing device open and silent.
    await unplugged();
    return;
  }
  const output = await outputLabel();
  if (output !== lastOutput) {
    lastOutput = output;
    await recheckRisk();
  }
}

// ---- Without a guitar ----

const toBuffer = (context: BaseAudioContext, sound: SoundFile) => {
  const buffer = context.createBuffer(
    1,
    sound.samples.length,
    sound.sampleRate,
  );
  buffer.copyToChannel(sound.samples, 0);
  return buffer;
};

function renderPhrase(phrase: Phrase, sampleRate: number) {
  return new Promise<PhraseResponse>((resolve, reject) => {
    const worker = new Worker(new URL("./phrase.worker.ts", import.meta.url), {
      type: "module",
    });
    const finish = () => worker.terminate();
    worker.onmessage = ({ data }: MessageEvent<PhraseResponse>) => {
      finish();
      resolve(data);
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message));
    };
    worker.postMessage({ phrase, sampleRate } satisfies PhraseRequest);
  });
}

async function loopOf(
  context: AudioContext,
  id: PhraseId,
): Promise<AudioBuffer | null> {
  const ready = loops.get(id);
  if (ready) return ready;
  if (id === "own") {
    recording ??= await loadSound("recording");
    if (!recording) return null;
    const buffer = toBuffer(context, recording);
    loops.set(id, buffer);
    return buffer;
  }
  const buffer = toBuffer(context, {
    name: id,
    sampleRate: context.sampleRate,
    samples: await renderPhrase(id, context.sampleRate),
  });
  loops.set(id, buffer);
  return buffer;
}

/** Loops a phrase through the chain in place of the guitar. False when there is nothing to play. */
export async function playPhrase(id: PhraseId): Promise<boolean> {
  const mine = ++phraseAttempt;
  set({ phrase: id, phraseLoading: true });
  openGuitar();
  try {
    const { context, phrases } = await openGraph();
    const buffer = await loopOf(context, id);
    if (mine !== phraseAttempt) return true;
    if (!buffer) {
      stopPhrase();
      return false;
    }
    fadeOutPhrase();
    syncRig();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    gain.gain.value = 0;
    glide(gain.gain, 1);
    source.connect(gain).connect(phrases);
    source.start();
    playing = { source, gain };
    set({ phraseLoading: false });
    return true;
  } catch {
    if (mine === phraseAttempt) stopPhrase();
    return false;
  }
}

function fadeOutPhrase() {
  if (!playing || !graph) return;
  const { source, gain } = playing;
  playing = null;
  glide(gain.gain, 0);
  source.stop(graph.context.currentTime + FADE_SEC * 3);
}

export function stopPhrase() {
  const mine = ++phraseAttempt;
  fadeOutPhrase();
  set({ phrase: null, phraseLoading: false });
  // The gain of the guitar comes back only when the phrase has gone, or its end would jump out.
  setTimeout(
    () => {
      if (mine !== phraseAttempt) return;
      syncRig();
      openGuitar();
    },
    FADE_SEC * 1000 * 3,
  );
  sleepWhenIdle();
}

async function decode(file: File): Promise<AudioBuffer> {
  const { context } = await openGraph();
  try {
    return await context.decodeAudioData(await file.arrayBuffer());
  } finally {
    sleepWhenIdle();
  }
}

/** Five minutes are plenty to try a tone on. */
const LONGEST_RECORDING_SEC = 300;

/** Throws when the browser cannot read the file. */
export async function openRecording(file: File) {
  const audio = await decode(file);
  const length = Math.min(
    audio.length,
    LONGEST_RECORDING_SEC * audio.sampleRate,
  );
  recording = {
    name: file.name.replace(/\.[^.]+$/, ""),
    sampleRate: audio.sampleRate,
    samples: levelRecording(
      Array.from({ length: audio.numberOfChannels }, (_, channel) =>
        audio.getChannelData(channel).subarray(0, length),
      ),
      audio.sampleRate,
    ),
  };
  loops.delete("own");
  void storeSound("recording", recording);
  await playPhrase("own");
}

/** Throws when the browser cannot read the file. */
export async function openCabinet(file: File): Promise<string> {
  const audio = await decode(file);
  const sound: SoundFile = {
    name: file.name.replace(/\.[^.]+$/, ""),
    sampleRate: audio.sampleRate,
    samples: new Float32Array(audio.getChannelData(0)),
  };
  graph?.node.setImpulse(audio);
  set({ cabinet: sound });
  void storeSound("cabinet", sound);
  return sound.name;
}

// ---- Levels and the tuner ----

const STALE_METER_MS = 200;

/** For drawing, once a frame. */
export function readLevels(): Levels {
  const { phrase, gear: mine, channel } = get();
  const fresh = performance.now() - meter.at < STALE_METER_MS;
  const bare = phrase ? 0 : (input?.peaks()[channel] ?? 0);
  return {
    input: phrase ? (fresh ? meter.input : 0) : bare * 10 ** (mine.gainDb / 20),
    output: fresh ? meter.output : 0,
    clipped: bare > 0.985,
    limiting: fresh ? meter.limiting : 0,
  };
}

/**
 * The guitar before the effects, for whatever listens to it: also while it is muted. The same
 * node for the whole visit, silent while nothing is plugged in; null before the first start.
 */
export const cleanGuitar = (): AudioNode | null => graph?.clean ?? null;

/** Bare level of every socket, dB: where is the guitar plugged in. */
export const readSockets = (): number[] => input?.peaks().map(toDb) ?? [];

/** Silences the guitar and listens to it. The returned function brings the sound back. */
export async function openTuner(
  settings: AnalyzerSettings,
  onFrame: (frame: TunerFrame) => void,
): Promise<() => void> {
  if (get().phrase) stopPhrase();
  const mine = ++tuning;
  if (get().muted !== "tuning") afterTuning = get().muted;
  if (!input) await startGuitar({ keepMuted: "tuning" });
  if (!input || !graph || mine !== tuning) return () => {};
  // A start that was already under way may have found speakers next to a microphone.
  const { muted } = get();
  if (muted && muted !== "tuning") afterTuning = muted;
  mute("tuning");
  let session: TunerSession | null = null;
  try {
    session = await startTunerSession({
      settings,
      onFrame,
      source: graph.clean,
    });
  } catch {
    // The needle stays still; the guitar itself is fine.
  }
  return () => {
    session?.stop();
    if (mine !== tuning || get().muted !== "tuning") return;
    set({ muted: afterTuning });
    openGuitar();
  };
}

// ---- The device around ----

async function lockScreen() {
  if (!("wakeLock" in navigator) || document.visibilityState !== "visible") {
    return;
  }
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (input) wakeLock = lock;
    else void lock.release();
  } catch {
    // Low battery: the screen may go dark.
  }
}

/** iOS otherwise plays an open microphone through the earpiece or stops one of the two. */
function setAudioSession(type: "auto" | "play-and-record") {
  const session = (navigator as { audioSession?: { type: string } })
    .audioSession;
  if (session) session.type = type;
}

if (typeof window !== "undefined") {
  navigator.mediaDevices?.addEventListener?.(
    "devicechange",
    () => void devicesChanged(),
  );
  // A call or a trip to the background stops sound on phones.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !graph) return;
    if ((input || playing) && graph.context.state !== "running") {
      void graph.context.resume().catch(() => {});
    }
    if (input) void lockScreen();
  });
}
