/**
 * Follows a recording and prints where the song was when, for debugging:
 *
 *   bun packages/audio/src/follow/bench/follow-wav.ts take.wav "Am F | C G / Dm | E"
 *
 * `|` separates bars, `/` lines. Options: `--repeat 3`, `--bpm 80`, `--capo 2`, `--every 0.5`
 * (print that often even without a change), `--notes "40 43:1 45"` instead of chords (MIDI
 * notes, `:beats`, `+` joins a double stop). The file is 16-bit PCM; for anything else first
 * `ffmpeg -i in.mp3 -ac 1 -c:a pcm_s16le out.wav`.
 */
import { parseArgs } from "node:util";

import { toMono } from "../../pcm";
import { decodeWavPcm16Mono } from "../../test-utils/wav";
import { createListener } from "../listener";
import { riffOf, songOf } from "./songs";

const CHUNK = 512;

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    repeat: { type: "string", default: "1" },
    bpm: { type: "string" },
    capo: { type: "string" },
    every: { type: "string" },
    notes: { type: "string" },
    sensitivity: { type: "string" },
  },
});
const [file, chords] = positionals;
if (!file || !(chords || values.notes)) {
  console.error('usage: follow-wav.ts take.wav "Am F | C G / Dm | E"');
  process.exit(1);
}

/** A `/` between spaces ends a line, inside a chord (`D/F#`) it names the bass. */
const once = (values.notes ?? chords ?? "").split(/\s+\/\s+/);
const lines = Array.from({ length: Number(values.repeat) }, () => once).flat();
const events = values.notes ? riffOf(lines) : songOf(lines);

const bytes = await Bun.file(file).bytes();
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
if (view.getUint16(34, true) !== 16) {
  console.error("16-bit PCM only, convert the file with ffmpeg first");
  process.exit(1);
}
const wav = decodeWavPcm16Mono(bytes);
const samples = toMono(wav.samples, view.getUint16(22, true));

const number = (value: string | undefined) =>
  value === undefined ? undefined : Number(value);
const listener = createListener(wav.sampleRate, {
  events,
  mode: values.notes ? "notes" : "chords",
  bpm: number(values.bpm),
  capo: number(values.capo),
  sensitivity: number(values.sensitivity),
});

const every = number(values.every) ?? Infinity;
let previous = "";
let printed = -Infinity;
let busy = 0;
console.log("   time  event        beat  status     sure  heard");
for (let i = 0; i < samples.length; i += CHUNK) {
  const before = performance.now();
  const states = listener.push(samples.subarray(i, i + CHUNK));
  busy += performance.now() - before;
  const time = (i + CHUNK) / wav.sampleRate;
  for (const { eventId, beat, confidence, status, heard } of states) {
    const key = `${eventId} ${status}`;
    if (key === previous && time - printed < every) {
      continue;
    }
    previous = key;
    printed = time;
    const event = events[eventId];
    const name = event.chord ?? event.pitches?.join("+") ?? "";
    console.log(
      [
        time.toFixed(2).padStart(7),
        `#${eventId} ${name}`.padEnd(11),
        beat.toFixed(1).padStart(5),
        status.padEnd(9),
        confidence.toFixed(2),
        heard.chord ?? heard.pitches.join(" "),
      ].join("  "),
    );
  }
}
const seconds = samples.length / wav.sampleRate;
console.log(
  `${seconds.toFixed(0)} s of sound in ${busy.toFixed(0)} ms, ${(busy / 10 / seconds).toFixed(2)}% of real time`,
);
