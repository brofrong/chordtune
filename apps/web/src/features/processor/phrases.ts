import type { DemoTrack } from "@chordtune/audio";

/** Dry phrases that go through the chain when there is no guitar at hand. */
export const PHRASES = [
  "strums",
  "picking",
  "riff",
  "lead",
  "bass",
] as const satisfies readonly DemoTrack[];
export type Phrase = (typeof PHRASES)[number];
/** `own` is a recording the player opened; it never leaves the page. */
export type PhraseId = Phrase | "own";

/** Where the music comes round, in seconds. What still rings after that is laid over the start. */
const LOOP_SEC: Record<Phrase, number> = {
  strums: 8,
  picking: 8,
  riff: 8,
  lead: 10,
  bass: 8,
};
const SEAM_SEC = 0.004;

export type PhraseRequest = { phrase: Phrase; sampleRate: number };
export type PhraseResponse = Float32Array<ArrayBuffer>;

export function toLoop(
  samples: Float32Array,
  phrase: Phrase,
  sampleRate: number,
): Float32Array<ArrayBuffer> {
  const length = Math.min(
    samples.length,
    Math.round(LOOP_SEC[phrase] * sampleRate),
  );
  const loop = new Float32Array(samples.subarray(0, length));
  const seam = SEAM_SEC * sampleRate;
  for (let i = length; i < samples.length; i++) {
    // The tail is cut where the render ends; let it get there quietly.
    const left = Math.min(1, (samples.length - i) / (seam * 20));
    loop[i - length] += samples[i] * left;
  }
  return loop;
}

/** The presets expect the loudest strums at this level. */
const REFERENCE_PEAK = 10 ** (-10 / 20);
const STRETCH_SEC = 0.05;

/** One channel at the level the presets were made for, looping without a click. */
export function levelRecording(
  channels: readonly Float32Array[],
  sampleRate: number,
): Float32Array<ArrayBuffer> {
  // An interface often records the guitar into one side only: take the louder one.
  const energy = channels.map((samples) =>
    samples.reduce((sum, x) => sum + x * x, 0),
  );
  const samples = channels[energy.indexOf(Math.max(...energy))];
  const stretch = Math.max(1, Math.round(STRETCH_SEC * sampleRate));
  const peaks: number[] = [];
  for (let from = 0; from < samples.length; from += stretch) {
    let peak = 0;
    for (const x of samples.subarray(from, from + stretch)) {
      peak = Math.max(peak, x, -x);
    }
    peaks.push(peak);
  }
  peaks.sort((a, b) => a - b);
  // One stray knock must not decide the level.
  const loud = peaks[Math.floor(peaks.length * 0.97)] ?? 0;
  const gain = loud > 1e-4 ? REFERENCE_PEAK / loud : 1;
  const edge = Math.min(
    samples.length / 2,
    Math.round(SEAM_SEC * 5 * sampleRate),
  );
  return Float32Array.from(samples, (x, i) => {
    const fade = Math.min(1, i / edge, (samples.length - 1 - i) / edge);
    return Math.max(-1, Math.min(1, x * gain)) * fade;
  });
}
