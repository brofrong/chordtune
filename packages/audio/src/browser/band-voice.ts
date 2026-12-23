import type { Tone } from "../band/tone";
import type { BandNote } from "../band/types";
import { pitchCurve } from "../pitch-curve";

/** Rendered and decoded sounds of a long song with many instruments stay under this. */
const CACHE_BYTES = 64 * 2 ** 20;
const MIN_FADE_SEC = 0.005;

/** AudioBuffers by sample key; the longest unused go first when there are too many. */
export type BufferCache = {
  get(sample: Tone["sample"]): AudioBuffer;
  has(key: string): boolean;
};

export function createBufferCache(
  context: BaseAudioContext,
  maxBytes = CACHE_BYTES,
): BufferCache {
  const buffers = new Map<string, AudioBuffer>();
  let bytes = 0;
  return {
    has: (key) => buffers.has(key),
    get(sample) {
      let buffer = buffers.get(sample.key);
      if (buffer) {
        buffers.delete(sample.key);
      } else {
        const samples = sample.read();
        buffer = context.createBuffer(1, samples.length, sample.rate);
        buffer.copyToChannel(samples, 0);
        bytes += samples.byteLength;
        for (const [key, { length }] of buffers) {
          if (bytes <= maxBytes) {
            break;
          }
          buffers.delete(key);
          bytes -= length * 4;
        }
      }
      buffers.set(sample.key, buffer);
      return buffer;
    },
  };
}

export type VoiceTime = {
  when: number;
  end: number;
  /** Song speed: bends and slides take less time in a faster song. */
  speed: number;
};

export type Voice = {
  readonly start: number;
  /** Lets go at `at`, sooner or later than planned. */
  release(at: number): void;
  /** Cuts the sound at `at`, softly enough not to click. */
  cut(at: number, fadeSec: number): void;
};

/** Plays one tone of a note. Everything is decided here, so a voice needs no further care. */
export function startVoice(
  context: BaseAudioContext,
  destination: AudioNode,
  buffers: BufferCache,
  tone: Tone,
  note: Pick<BandNote, "bend" | "vibrato">,
  { when, end, speed }: VoiceTime,
  onEnded: (voice: Voice) => void,
): Voice {
  const source = context.createBufferSource();
  source.buffer = buffers.get(tone.sample);
  source.playbackRate.value = tone.rate;
  if (tone.sample.loop) {
    source.loop = true;
    [source.loopStart, source.loopEnd] = tone.sample.loop;
  }
  const curve = pitchCurve(
    {
      bend: note.bend?.map((point) => ({ ...point, time: point.time / speed })),
      vibrato: note.vibrato,
    },
    Math.min(end - when, 8),
  );
  curve.forEach(({ time, rate }, i) => {
    if (i === 0) {
      source.playbackRate.setValueAtTime(rate * tone.rate, when + time);
    } else {
      source.playbackRate.linearRampToValueAtTime(
        rate * tone.rate,
        when + time,
      );
    }
  });

  const envelope = context.createGain();
  const level = envelope.gain;
  if (tone.attack > 0) {
    level.setValueAtTime(0, when);
    level.linearRampToValueAtTime(tone.gain, when + tone.attack);
  } else {
    level.setValueAtTime(tone.gain, when);
  }
  if (tone.decay > 0) {
    level.setTargetAtTime(
      tone.gain * tone.sustain,
      when + tone.attack,
      tone.decay,
    );
  }
  envelope.connect(destination);

  let head: AudioNode = envelope;
  if (tone.cutoff !== null) {
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = tone.cutoff;
    filter.connect(envelope);
    head = filter;
  }
  source.connect(head);

  const fall = (at: number, fadeSec: number) => {
    const from = Math.max(at, when + tone.attack);
    level.setTargetAtTime(0, from, Math.max(fadeSec, MIN_FADE_SEC) / 4);
    source.stop(from + fadeSec * 1.6);
  };
  const voice: Voice = {
    start: when,
    release(at) {
      if (tone.oneShot) {
        return;
      }
      level.cancelScheduledValues(Math.max(at, when + tone.attack));
      fall(at, tone.release);
    },
    cut(at, fadeSec) {
      if (when >= at) {
        source.stop();
        envelope.disconnect();
        onEnded(voice);
        return;
      }
      level.cancelScheduledValues(at);
      level.setTargetAtTime(0, at, fadeSec / 4);
      source.stop(at + fadeSec * 1.6);
    },
  };
  source.onended = () => {
    envelope.disconnect();
    onEnded(voice);
  };
  source.start(when);
  if (!tone.oneShot) {
    fall(end, tone.release);
  }
  return voice;
}
