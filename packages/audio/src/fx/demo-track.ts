/**
 * Short dry performances: by the synthesised guitar for levelling presets and for renders, by a
 * recorded one for listening.
 */
import { perform as asPlayed } from "../band/perform";
import type { Instrument } from "../band/tone";
import { CHORD_CATALOG } from "../guitar-synth";
import { midiToHz } from "../pitch";
import { renderString, STRING_RATE, type StringTouch } from "../string-synth";
import { REFERENCE_PEAK_DB } from "./level";

type Hit = {
  at: number;
  midi: number;
  string: number;
  touch?: StringTouch;
  gain?: number;
};

function perform(
  hits: readonly Hit[],
  sec: number,
  rate: number,
  guitar?: Instrument,
) {
  const out = guitar
    ? recorded(hits, sec, rate, guitar)
    : synthesised(hits, sec, rate);
  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  const gain = 10 ** (REFERENCE_PEAK_DB / 20) / peak;
  return out.map((x) => x * gain);
}

/** What the band player does with the same notes, without a browser. */
function recorded(
  hits: readonly Hit[],
  sec: number,
  rate: number,
  guitar: Instrument,
) {
  const out = new Float32Array(Math.round(sec * rate));
  const sorted = hits.toSorted((a, b) => a.at - b.at);
  const notes = sorted.map((hit, index) => ({
    time: hit.at,
    end:
      sorted.find((other, i) => i > index && other.string === hit.string)?.at ??
      sec,
    midi: hit.midi,
    string: OPEN.length - hit.string,
    gain: hit.gain ?? 1,
    muted: hit.touch === "palm",
    ...(hit.touch === "legato" && { legato: true as const }),
  }));
  asPlayed(notes, "electric").forEach((note, index) => {
    for (const tone of guitar.tones(note, index)) {
      const samples = tone.sample.read();
      const step = (tone.sample.rate * tone.rate) / rate;
      const start = Math.round(note.time * rate);
      const held = Math.round((note.end - note.time) * rate);
      const fall = Math.exp(-4 / (tone.release * rate));
      const dark = tone.cutoff
        ? 1 - Math.exp((-2 * Math.PI * tone.cutoff) / rate)
        : 1;
      let level = tone.gain;
      let value = 0;
      for (let i = 0; i + start < out.length && level > 1e-5; i++) {
        const at = i * step;
        const j = Math.floor(at);
        if (j + 1 >= samples.length) break;
        const x = samples[j] + (at - j) * (samples[j + 1] - samples[j]);
        value += dark * (x - value);
        const rise = tone.attack ? Math.min(1, i / (tone.attack * rate)) : 1;
        out[start + i] += value * level * rise;
        if (i > held) level *= fall;
      }
    }
  });
  return out;
}

/** The next hit on a string damps the one before, as in the player. */
function synthesised(hits: readonly Hit[], sec: number, rate: number) {
  const out = new Float32Array(Math.round(sec * rate));
  const sorted = hits.toSorted((a, b) => a.at - b.at);
  sorted.forEach((hit, index) => {
    const samples = renderString(midiToHz(hit.midi), {
      touch: hit.touch ?? "pick",
      take: index % 3,
    });
    const next = sorted.find(
      (other, i) => i > index && other.string === hit.string,
    );
    const start = Math.round(hit.at * rate);
    const choke = next ? Math.round(next.at * rate) - start : out.length;
    const ratio = STRING_RATE / rate;
    for (let i = 0; i + start < out.length; i++) {
      const at = i * ratio;
      const j = Math.floor(at);
      if (j + 1 >= samples.length) break;
      const damping = i > choke ? Math.exp(-(i - choke) / (0.005 * rate)) : 1;
      if (damping < 1e-4) break;
      out[start + i] +=
        (samples[j] + (at - j) * (samples[j + 1] - samples[j])) *
        (hit.gain ?? 1) *
        damping;
    }
  });
  return out;
}

const OPEN = [40, 45, 50, 55, 59, 64];

function strum(at: number, label: string, gain = 1, up = false): Hit[] {
  const frets = CHORD_CATALOG.find((chord) => chord.label === label)!.frets;
  return frets.flatMap((fret, string) =>
    fret === null
      ? []
      : [
          {
            at: at + (up ? 5 - string : string) * 0.009,
            midi: OPEN[string] + fret,
            string,
            gain,
          },
        ],
  );
}

function strums(rate: number, guitar?: Instrument) {
  const pattern = [
    [0, 1, 0],
    [2, 0.7, 0],
    [3, 0.5, 1],
    [5, 0.55, 1],
    [6, 0.8, 0],
    [7, 0.5, 1],
  ];
  const hits = ["Am", "F", "C", "G"].flatMap((label, bar) =>
    pattern.flatMap(([eighth, gain, up]) =>
      strum(bar * 2 + eighth * 0.25, label, gain, up === 1),
    ),
  );
  return perform(hits, 9.5, rate, guitar);
}

function picking(rate: number, guitar?: Instrument) {
  const hits = ["Am", "F", "C", "G"].flatMap((label, bar) => {
    const notes = strum(0, label);
    const top = notes.slice(-3);
    return [notes[0], ...top, top[1], top[0], top[2], top[1]].map(
      (note, i) => ({ ...note, at: bar * 2 + i * 0.25, gain: i ? 0.7 : 1 }),
    );
  });
  return perform(hits, 9.5, rate, guitar);
}

/** Power chords with palm mutes between. */
function riff(rate: number, guitar?: Instrument) {
  const hits: Hit[] = [];
  const chords = [40, 43, 45, 38 + 5];
  chords.forEach((root, bar) => {
    for (let i = 0; i < 8; i++) {
      const at = bar * 2 + i * 0.25;
      if (i === 0 || i === 5) {
        [0, 7, 12].forEach((step, string) =>
          hits.push({ at: at + string * 0.004, midi: root + step, string }),
        );
      } else {
        hits.push({ at, midi: root, string: 0, touch: "palm", gain: 0.9 });
      }
    }
  });
  return perform(hits, 9.5, rate, guitar);
}

function lead(rate: number, guitar?: Instrument) {
  const melody = [69, 72, 74, 76, 74, 72, 69, 67, 69, 72, 76, 79, 81, 79, 76];
  let at = 0;
  const hits = melody.map((midi, i) => {
    const hit = {
      at,
      midi,
      string: midi > 73 ? 5 : 4,
      touch: i % 3 === 2 ? ("legato" as const) : ("pick" as const),
    };
    at += i % 7 === 6 ? 1.5 : 0.5;
    return hit;
  });
  return perform(hits, 10.5, rate, guitar);
}

function bass(rate: number, guitar?: Instrument) {
  const roots = [33, 29, 36, 31];
  const hits = roots.flatMap((root, bar) =>
    [0, 0, 7, 12, 0, 0, 7, 5].map((step, i) => ({
      at: bar * 2 + i * 0.25,
      midi: root + step,
      string: 0,
      gain: i % 4 ? 0.8 : 1,
    })),
  );
  return perform(hits, 9.5, rate, guitar);
}

export const DEMO_TRACKS = { strums, picking, riff, lead, bass };
export type DemoTrack = keyof typeof DEMO_TRACKS;
