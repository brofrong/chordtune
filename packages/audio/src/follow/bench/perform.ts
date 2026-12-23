import { OPEN_STRING_MIDI } from "../../guitar-synth";
import { midiToHz } from "../../pitch";
import { mulberry32 } from "../../random";
import {
  renderString,
  STRING_RATE,
  type StringTouch,
} from "../../string-synth";
import { voicingFor } from "../../voicing";
import type { FollowEvent } from "../types";

/** One event of the song as the pretend player plays it. */
export type Played = {
  event: number;
  /** Silence before it, in seconds: the player stopped. */
  pause?: number;
  /** Plays this instead of what is written. */
  wrong?: string;
};

export type Pattern = "quarters" | "eighths" | "bar" | "pick" | "muted";

export type PerformOptions = {
  events: readonly FollowEvent[];
  played: readonly Played[];
  bpm: number;
  pattern?: Pattern;
  capo?: number;
  /** Tempo swings by this share over about 20 seconds. */
  drift?: number;
  /** How far strokes are off the beat, seconds. */
  jitter?: number;
  detuneCents?: number;
  /** Level of the room noise, 0.001 is a quiet room. */
  noise?: number;
  /** Level of the voice, the guitar is about 0.07. */
  voice?: number;
  lead?: number;
  tail?: number;
  seed?: number;
};

export type Performance = {
  samples: Float32Array;
  sampleRate: number;
  /** When each event really started. */
  truth: { time: number; event: number; pauseBefore: number }[];
  /** When the last note was struck before each pause, and when playing went on. */
  pauses: { from: number; to: number }[];
  end: number;
};

type Stroke = { at: number; up?: boolean; muted?: boolean; string?: number };

const PATTERNS: Record<Exclude<Pattern, "bar">, Stroke[]> = {
  quarters: [{ at: 0 }, { at: 1 }, { at: 2 }, { at: 3 }],
  eighths: [
    { at: 0 },
    { at: 1 },
    { at: 1.5, up: true },
    { at: 2.5, up: true },
    { at: 3 },
    { at: 3.5, up: true },
  ],
  muted: [
    { at: 0 },
    { at: 1, muted: true },
    { at: 1.5, up: true },
    { at: 2.5, up: true },
    { at: 3, muted: true },
    { at: 3.5, up: true },
  ],
  pick: [0, 3, 2, 1, 0, 3, 2, 1].map((string, i) => ({ at: i / 2, string })),
};

/** Renders a performance with the player's strings and says where in the song it was when. */
export function perform({
  events,
  played,
  bpm,
  pattern = "eighths",
  capo = 0,
  drift = 0,
  jitter = 0.01,
  detuneCents = 0,
  noise = 0.0003,
  voice = 0,
  lead = 1,
  tail = 1,
  seed = 1,
}: PerformOptions): Performance {
  const rng = mulberry32(seed);
  const truth: Performance["truth"] = [];
  const pauses: Performance["pauses"] = [];
  type Hit = {
    time: number;
    midi: number;
    touch: StringTouch;
    gain: number;
    string: number;
  };
  const hits: Hit[] = [];
  const sung: { from: number; to: number; tones: number[] }[] = [];
  const beatAt = (time: number) =>
    (60 / bpm) * (1 + drift * Math.sin((2 * Math.PI * time) / 20));
  let time = lead;
  let lastHit = lead;

  for (const { event: index, pause = 0, wrong } of played) {
    const event = events[index];
    if (pause > 0) {
      pauses.push({ from: lastHit, to: time + pause });
      time += pause;
    }
    truth.push({ time, event: index, pauseBefore: pause });
    const beat = beatAt(time);
    if (event.pitches && !event.chord) {
      const at = time + (rng() - 0.5) * jitter;
      for (const midi of wrong ? [Number(wrong)] : event.pitches) {
        const string = OPEN_STRING_MIDI.findLastIndex((open) => open <= midi);
        const gain = 0.8 + rng() * 0.4;
        hits.push({ time: at, midi, touch: "pick", gain, string });
      }
      lastHit = at;
      const root = event.pitches[0];
      sung.push({
        from: time,
        to: time + event.beats * beat,
        tones: [root, root + 7],
      });
      time += event.beats * beat;
      continue;
    }
    const frets = voicingFor(wrong ?? event.chord ?? "C") ?? [];
    const strings = frets.flatMap((fret, string) =>
      fret === null ? [] : [{ string, midi: OPEN_STRING_MIDI[string] + fret }],
    );
    const strokes =
      pattern === "bar" ? [{ at: 0 } as Stroke] : PATTERNS[pattern];
    for (const stroke of strokes) {
      if (stroke.at >= event.beats) {
        break;
      }
      const at = time + stroke.at * beat + (rng() - 0.5) * jitter;
      lastHit = at;
      const gain = (stroke.up ? 0.6 : 0.9) + rng() * 0.3;
      if (stroke.muted) {
        hits.push({ time: at, midi: 40, touch: "slap", gain, string: -1 });
        continue;
      }
      const chosen =
        stroke.string !== undefined
          ? [
              stroke.string === 0
                ? strings[0]
                : (strings.at(-stroke.string) ?? strings[0]),
            ]
          : stroke.up
            ? strings.slice(-4).toReversed()
            : strings;
      chosen.forEach(({ string, midi }, i) => {
        hits.push({
          time: at + i * 0.008,
          midi: midi + capo,
          touch: "pick",
          gain,
          string,
        });
      });
    }
    sung.push({
      from: time,
      to: time + event.beats * beat,
      tones: strings.map(({ midi }) => midi + capo),
    });
    time += event.beats * beat;
  }

  const end = time;
  const out = new Float32Array(Math.ceil((end + tail) * STRING_RATE));
  const factor = 2 ** (detuneCents / 1200);
  hits.sort((a, b) => a.time - b.time);
  hits.forEach((hit, i) => {
    const sound = stringSound(midiToHz(hit.midi) * factor, hit.touch, i % 5);
    // A string stops when it is struck again; a slap stops all of them.
    const next = hits.find(
      (other, j) =>
        j > i &&
        (other.string === hit.string || other.string === -1) &&
        other.time > hit.time,
    );
    const start = Math.floor(hit.time * STRING_RATE);
    const length = Math.min(
      sound.length,
      out.length - start,
      next ? Math.floor((next.time - hit.time) * STRING_RATE) : Infinity,
    );
    const fade = Math.min(length, 0.02 * STRING_RATE);
    for (let k = 0; k < length; k++) {
      out[start + k] += sound[k] * hit.gain * Math.min(1, (length - k) / fade);
    }
  });
  if (voice > 0) {
    for (const { from, to, tones } of sung) {
      sing(out, from, to, tones, voice, rng);
    }
  }
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    low += 0.1 * ((rng() * 2 - 1) * 3 - low);
    out[i] += noise * (low + rng() * 2 - 1);
  }
  return { samples: out, sampleRate: STRING_RATE, truth, pauses, end };
}

const sounds = new Map<string, Float32Array>();

/** Rendering a string is most of the work, and a song repeats a few dozen of them. */
function stringSound(hz: number, touch: StringTouch, take: number) {
  const key = `${hz}|${touch}|${take}`;
  const known = sounds.get(key);
  if (known) {
    return known;
  }
  const sound = renderString(hz, { touch, take });
  sounds.set(key, sound);
  return sound;
}

/** A voice over one chord: syllables on chord tones and their neighbours, with vibrato. */
function sing(
  out: Float32Array,
  from: number,
  to: number,
  tones: number[],
  level: number,
  rng: () => number,
) {
  let at = from + rng() * 0.2;
  while (at < to - 0.15) {
    const length = 0.18 + rng() * 0.5;
    const tone = tones[Math.floor(rng() * tones.length)];
    // Between A2 and A4, a third of the syllables off the chord.
    let midi = 45 + ((((tone - 45) % 12) + 12) % 12) + (rng() < 0.5 ? 12 : 0);
    if (rng() < 0.35) {
      midi += rng() < 0.5 ? 2 : -1;
    }
    const scoop = 0.6 * rng();
    const start = Math.floor(at * STRING_RATE);
    const count = Math.min(
      Math.floor(length * STRING_RATE),
      out.length - start,
    );
    const formant = 450 + rng() * 500;
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = i / STRING_RATE;
      const bend =
        -scoop * Math.exp(-t / 0.05) + 0.25 * Math.sin(2 * Math.PI * 5.5 * t);
      const hz = midiToHz(midi + bend);
      phase += (2 * Math.PI * hz) / STRING_RATE;
      const envelope = Math.min(1, t / 0.04, (length - t) / 0.06);
      let value = 0;
      for (let h = 1; h <= 14; h++) {
        const f = h * hz;
        const amp =
          1 / (1 + ((f - formant) / 250) ** 2) +
          0.35 / (1 + ((f - 2400) / 500) ** 2) +
          0.25 / h;
        value += amp * Math.sin(phase * h);
      }
      out[start + i] += level * Math.max(0, envelope) * value;
    }
    at += length + rng() * 0.25;
  }
}
