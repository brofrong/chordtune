import { RIG_LEVEL } from "../band/mix";
import type { Instrument } from "../band/tone";
import type { BandNote } from "../band/types";
import type { Rig } from "../fx/rig";
import { mulberry32 } from "../random";
import { createLiteRig } from "./band-lite-rig";
import {
  type BufferCache,
  createBufferCache,
  startVoice,
  type Voice,
} from "./band-voice";
import { canProcessLive, createRigNode, type RigNode } from "./fx-node";
import { softClip } from "./output";

/** Time constant of knobs and mutes: quick, without a click. */
const GLIDE_SEC = 0.012;
const RIG_FADE_SEC = 0.04;
/** The master leaves this much room before the limiter works. */
const LIMIT_DB = -5;
/** What the browser's compressor adds by itself at these settings. */
const LIMIT_MAKEUP = 10 ** (2 / 20);
/** Leaves six or seven loud parts at about −14 LUFS. */
const MASTER = 0.8;
const CLIP_HEADROOM = 4;
const CLIP_POINTS = 4097;
const ROOM_SEC = 1.3;
const ROOM_DECAY_SEC = 0.24;
const ROOM_LEVEL = 0.5;
const CHOKE_SEC = 0.02;

export type MixerTrackOptions = {
  instrument: Instrument;
  /** Brings the instrument to the common loudness, before volume. */
  trim: number;
  pan: number;
  /** Share of the common room, 0–1. */
  room: number;
  /** Gain between the instrument and its rig, dB. */
  rigInputDb: number;
  /** Shapes a clean signal, when there is no rig. */
  tone?: readonly BiquadFilterOptions[];
};

export type NoteTime = { when: number; end: number; speed: number };

export type MixerTrack = {
  /** `hit` is the place of the note in its track, so the same note always sounds the same. */
  play(note: BandNote, hit: number, time: NoteTime): void;
  /** Render or decode what the note needs, ahead of its time. True when it was work. */
  prepare(note: BandNote, hit: number): boolean;
  setGain(gain: number): void;
  /**
   * The amp and pedals, or none. `lite` takes a cheap likeness instead of the engine;
   * a rig that is already there keeps its kind.
   */
  setRig(rig: Rig | null, lite?: boolean): Promise<void>;
  /** Stops what sounds, and what is planned, at `at`. */
  cut(at: number, fadeSec: number): void;
  /** Drops only what has not started by `at`. */
  cancelAfter(at: number): void;
  resetTail(): void;
  dispose(): void;
};

export type BandMixer = {
  readonly context: BaseAudioContext;
  readonly buffers: BufferCache;
  addTrack(options: MixerTrackOptions): MixerTrack;
  /** For sources that bring their own nodes, as stems. */
  readonly input: AudioNode;
  /** The whole band up or down. */
  fade(to: number, at: number, sec: number): void;
  /** Off the speakers nothing is computed: a rig would work on through a pause. */
  setConnected(on: boolean): void;
  dispose(): void;
};

export function createBandMixer(context: BaseAudioContext): BandMixer {
  const buffers = createBufferCache(context);
  const input = context.createGain();
  const master = context.createGain();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = LIMIT_DB;
  limiter.knee.value = 4;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  const scale = context.createGain();
  scale.gain.value = MASTER / CLIP_HEADROOM / LIMIT_MAKEUP;
  const clip = context.createWaveShaper();
  clip.curve = Float32Array.from({ length: CLIP_POINTS }, (_, i) =>
    softClip(((2 * i) / (CLIP_POINTS - 1) - 1) * CLIP_HEADROOM),
  );
  input.connect(master);
  master.connect(limiter);
  limiter.connect(scale);
  scale.connect(clip);
  clip.connect(context.destination);
  let connected = true;

  const roomInput = context.createGain();
  const room = context.createConvolver();
  room.buffer = roomBuffer(context);
  const roomLevel = context.createGain();
  roomLevel.gain.value = ROOM_LEVEL;
  roomInput.connect(room);
  room.connect(roomLevel);
  roomLevel.connect(input);

  return {
    context,
    buffers,
    input,
    addTrack: (options) =>
      createTrack(context, buffers, options, input, roomInput),
    fade(to, at, sec) {
      master.gain.cancelScheduledValues(at);
      master.gain.setTargetAtTime(to, at, sec / 4);
    },
    setConnected(on) {
      if (on !== connected) {
        connected = on;
        if (on) {
          clip.connect(context.destination);
        } else {
          clip.disconnect();
        }
      }
    },
    dispose() {
      clip.disconnect();
      input.disconnect();
    },
  };
}

function createTrack(
  context: BaseAudioContext,
  buffers: BufferCache,
  options: MixerTrackOptions,
  output: AudioNode,
  room: AudioNode,
): MixerTrack {
  const { instrument, trim, pan, rigInputDb } = options;
  const input = context.createGain();
  const dry = context.createGain();
  dry.gain.value = trim;
  const wet = context.createGain();
  wet.gain.value = 0;
  const level = context.createGain();
  const panner = context.createStereoPanner();
  panner.pan.value = pan;
  let last: AudioNode = input;
  for (const shape of options.tone ?? []) {
    const filter = new BiquadFilterNode(context, shape);
    last.connect(filter);
    last = filter;
  }
  last.connect(dry);
  dry.connect(level);
  wet.connect(level);
  level.connect(panner);
  panner.connect(output);
  if (options.room > 0) {
    const send = context.createGain();
    send.gain.value = options.room;
    panner.connect(send);
    send.connect(room);
  }

  const voices = new Set<Voice>();
  const choked = new Map<string, Voice>();
  let rig: Pick<
    RigNode,
    "input" | "output" | "setRig" | "reset" | "dispose"
  > | null = null;
  let wanted: Rig | null = null;
  const forget = (voice: Voice) => {
    voices.delete(voice);
    for (const [group, other] of choked) {
      if (other === voice) {
        choked.delete(group);
      }
    }
  };
  /** Until the first note there is nothing to glide from. */
  let started = false;
  const turn = (param: AudioParam, to: number, glideSec: number) => {
    if (started) {
      param.setTargetAtTime(to, context.currentTime, glideSec);
    } else {
      param.value = to;
    }
  };
  // Asked anew after waiting, when it may have changed.
  const latestOf = () => wanted;
  const mix = (withRig: boolean) => {
    turn(dry.gain, withRig ? 0 : trim, RIG_FADE_SEC / 4);
    turn(wet.gain, withRig ? RIG_LEVEL : 0, RIG_FADE_SEC / 4);
  };

  return {
    play(note, hit, time) {
      started = true;
      for (const tone of instrument.tones(note, hit)) {
        if (tone.choke) {
          choked.get(tone.choke)?.cut(time.when, CHOKE_SEC);
        }
        const voice = startVoice(
          context,
          input,
          buffers,
          tone,
          note,
          time,
          forget,
        );
        voices.add(voice);
        if (tone.choke) {
          choked.set(tone.choke, voice);
        }
      }
    },
    prepare(note, hit) {
      let worked = false;
      for (const { sample } of instrument.tones(note, hit)) {
        if (!buffers.has(sample.key)) {
          buffers.get(sample);
          worked = true;
        }
      }
      return worked;
    },
    setGain(gain) {
      turn(level.gain, gain, GLIDE_SEC);
    },
    async setRig(settings, lite = false) {
      if (settings === wanted) {
        return;
      }
      wanted = settings;
      if (!settings) {
        if (rig) {
          mix(false);
          const old = rig;
          rig = null;
          setTimeout(() => old.dispose(), RIG_FADE_SEC * 4000);
        }
        return;
      }
      if (rig) {
        rig.setRig(settings);
        return;
      }
      const engine =
        lite || !canProcessLive()
          ? null
          : await createRigNode(context, settings, {
              inputGainDb: rigInputDb,
            }).catch(() => null);
      // Another preset, or none, may have been asked for in the meantime.
      const latest = latestOf();
      if (!latest || rig) {
        engine?.dispose();
        return;
      }
      rig = engine ?? createLiteRig(context, latest, rigInputDb);
      rig.setRig(latest);
      input.connect(rig.input);
      rig.output.connect(wet);
      mix(true);
    },
    cut(at, fadeSec) {
      for (const voice of voices) {
        voice.cut(at, fadeSec);
      }
      choked.clear();
    },
    cancelAfter(at) {
      for (const voice of voices) {
        if (voice.start >= at) {
          voice.cut(at, 0);
        }
      }
    },
    resetTail() {
      rig?.reset();
    },
    dispose() {
      this.cut(context.currentTime, 0.01);
      rig?.dispose();
      rig = null;
      wanted = null;
      panner.disconnect();
    },
  };
}

/** A medium room: early darker noise in each ear, one for the whole band. */
function roomBuffer(context: BaseAudioContext): AudioBuffer {
  const length = Math.floor(context.sampleRate * ROOM_SEC);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  const predelay = Math.floor(context.sampleRate * 0.012);
  for (const channel of [0, 1]) {
    const rng = mulberry32(channel + 31);
    const samples = new Float32Array(length);
    let low = 0;
    let power = 0;
    for (let i = predelay; i < length; i++) {
      const t = (i - predelay) / context.sampleRate;
      const dark = 0.5 * Math.exp(-t * 3) + 0.08;
      low += dark * (rng() * 2 - 1 - low);
      samples[i] = low * Math.exp(-t / ROOM_DECAY_SEC);
      power += samples[i] ** 2;
    }
    const gain = 1 / Math.sqrt(power);
    for (let i = 0; i < length; i++) {
      samples[i] *= gain;
    }
    buffer.copyToChannel(samples, channel);
  }
  return buffer;
}
