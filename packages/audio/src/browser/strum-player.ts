import { acousticGuitar, touchOf } from "../band/synth-instruments";
import type { Instrument, Tone } from "../band/tone";
import { pitchCurve } from "../pitch-curve";
import { STRING_RING_SEC } from "../string-synth";
import type { ScheduledNote } from "../strum-schedule";
import { getAudioContext } from "./audio-context";
import { loadInstruments } from "./band-sounds";
import { getOutput } from "./output";

const LOOKAHEAD_SEC = 0.2;
const SCHEDULE_EVERY_MS = 50;
const START_DELAY_SEC = 0.05;
/** A new hit on a string damps the previous one over roughly this time. */
const CHOKE_SEC = 0.015;
const PALM_CHOKE_SEC = 0.008;
const MASTER_GAIN = 1.86;
/** Stopping lets go of the strings instead of cutting the wave, which would click. */
const STOP_FADE_SEC = 0.03;
const END_FADE_SEC = 0.5;
/** Notes this close to the start are rendered before the clock runs, so they are not late. */
const READY_SEC = 0.5;
/** Later ones are rendered this far ahead, one at a time. */
const RENDER_AHEAD_SEC = 3;
/** No hand hits twice the same. */
const HIT_VARIATION = 0.1;
/** The first tap waits this long for the recorded guitar, then plays the made-up one. */
const PATIENCE_MS = 700;

export type PlayOptions = {
  /** Start partway through the first pass, in the same seconds as the notes. */
  startSec?: number;
  /** Keep ticking through rests, even for an entirely silent score. */
  durationSec?: number;
  /** Repeat the notes every `loopSec` seconds until `stop()`. */
  loopSec?: number;
  /** Called every animation frame with the position in seconds (within the loop). */
  onTick?: (sec: number) => void;
};

export type StrumPlayer = {
  /** Resolves when playback ends or is stopped. A new call stops the previous one. */
  play(notes: readonly ScheduledNote[], options?: PlayOptions): Promise<void>;
  stop(): void;
};

const buffers = new Map<string, AudioBuffer>();
let recorded: Promise<Instrument> | null = null;

/** The recorded guitar, once for all players. Without a network the made-up one plays. */
function recordedGuitar(): Promise<Instrument> {
  recorded ??= loadInstruments(new Set(["guitar"])).then((found) => {
    const guitar = found.get("guitar") ?? acousticGuitar;
    if (guitar === acousticGuitar) {
      // Let the next tap try again.
      recorded = null;
    }
    return guitar;
  });
  return Promise.race([
    recorded,
    new Promise<Instrument>((resolve) =>
      setTimeout(() => resolve(acousticGuitar), PATIENCE_MS),
    ),
  ]);
}

function toneOf(
  guitar: Instrument,
  note: ScheduledNote,
  take: number,
): Tone | undefined {
  return guitar.tones({ ...note, end: note.time, take }, take)[0];
}

function stringBuffer(context: AudioContext, { sample }: Tone): AudioBuffer {
  let buffer = buffers.get(sample.key);
  if (!buffer) {
    const samples = sample.read();
    buffer = context.createBuffer(1, samples.length, sample.rate);
    buffer.copyToChannel(samples, 0);
    buffers.set(sample.key, buffer);
  }
  return buffer;
}

/** Keep the rotation for each pitch and articulation going across loop boundaries. */
function takesOf(
  notes: readonly ScheduledNote[],
  hits: Map<string, number>,
): number[] {
  return notes.map((note) => {
    const key = `${note.string}:${note.midi}:${touchOf(note)}`;
    const hit = hits.get(key) ?? 0;
    hits.set(key, hit + 1);
    return hit;
  });
}

/**
 * Plays scheduled string hits with look-ahead scheduling: every 50 ms the notes of the next
 * 200 ms are handed to the AudioContext, so timing does not depend on the main thread.
 */
export function createStrumPlayer(
  instrument: () => Promise<Instrument> = recordedGuitar,
): StrumPlayer {
  let generation = 0;
  let stopCurrent: (() => void) | null = null;

  return {
    async play(notes, options = {}) {
      const request = ++generation;
      stopCurrent?.();
      const context = await getAudioContext();
      const guitar = await instrument();
      if (
        request !== generation ||
        !context ||
        (!notes.length && !options.durationSec)
      ) {
        return;
      }

      await new Promise<void>((resolve) => {
        const master = context.createGain();
        master.gain.value = MASTER_GAIN;
        master.connect(getOutput(context));

        const offset = options.startSec ?? 0;
        const endSec =
          options.durationSec ?? (notes.at(-1)?.time ?? 0) + STRING_RING_SEC;
        const hits = new Map<string, number>();
        let takes = takesOf(notes, hits);
        const ringing = new Map<
          number,
          { gain: GainNode; source: AudioBufferSourceNode; midi: number }
        >();
        const sources = new Set<AudioBufferSourceNode>();
        let next = 0;
        while (next < notes.length && notes[next].time < offset - 1e-8) {
          next++;
        }
        let loopOffset = 0;

        let rendered = next;
        const render = (untilSec: number, most = Infinity) => {
          while (
            most > 0 &&
            rendered < notes.length &&
            notes[rendered].time <= untilSec
          ) {
            const known = buffers.size;
            const tone = toneOf(guitar, notes[rendered], takes[rendered]);
            if (tone) {
              stringBuffer(context, tone);
            }
            rendered++;
            most -= buffers.size - known;
          }
        };
        render(offset + READY_SEC);
        // Read the clock only now: rendering takes time.
        const startTime = context.currentTime + START_DELAY_SEC - offset;

        const dampStrings = (note: ScheduledNote, when: number) => {
          const seconds = note.dampAll ? PALM_CHOKE_SEC : CHOKE_SEC;
          for (const [string, last] of ringing) {
            const changed =
              note.shape &&
              note.shape[note.shape.length - string] !== last.midi;
            if (note.dampAll || changed || string === note.string) {
              last.gain.gain.setTargetAtTime(0, when, seconds / 3);
              last.source.stop(when + seconds * 3);
              ringing.delete(string);
            }
          }
        };

        const playNote = (index: number, when: number) => {
          const note = notes[index];
          dampStrings(note, when);
          const force = note.gain * (1 + (Math.random() - 0.5) * HIT_VARIATION);

          const tone = toneOf(guitar, { ...note, gain: force }, takes[index]);
          if (!tone) {
            return;
          }
          const gain = context.createGain();
          if (tone.attack > 0) {
            gain.gain.setValueAtTime(0, when);
            gain.gain.linearRampToValueAtTime(tone.gain, when + tone.attack);
          } else {
            gain.gain.setValueAtTime(tone.gain, when);
          }
          gain.connect(master);

          const source = context.createBufferSource();
          source.buffer = stringBuffer(context, tone);
          pitchCurve(note, STRING_RING_SEC).forEach(({ time, rate }, i) => {
            const value = rate * tone.rate;
            if (i === 0) {
              source.playbackRate.setValueAtTime(value, when + time);
            } else {
              source.playbackRate.linearRampToValueAtTime(value, when + time);
            }
          });
          if (tone.cutoff === null) {
            source.connect(gain);
          } else {
            const filter = context.createBiquadFilter();
            filter.type = "lowpass";
            filter.frequency.value = tone.cutoff;
            filter.connect(gain);
            source.connect(filter);
          }
          source.onended = () => {
            if (ringing.get(note.string)?.source === source) {
              ringing.delete(note.string);
            }
            sources.delete(source);
            gain.disconnect();
          };
          source.start(when);
          sources.add(source);
          if (!note.dead) {
            ringing.set(note.string, { gain, source, midi: note.midi });
          }
        };

        const schedule = () => {
          const horizon = context.currentTime - startTime + LOOKAHEAD_SEC;
          for (;;) {
            if (next >= notes.length) {
              if (!options.loopSec || !notes.length) {
                break;
              }
              next = 0;
              rendered = 0;
              takes = takesOf(notes, hits);
              loopOffset += options.loopSec;
            }
            const note = notes[next];
            if (note.time + loopOffset > horizon) {
              break;
            }
            playNote(next, startTime + loopOffset + note.time);
            next++;
          }
          render(horizon - loopOffset + RENDER_AHEAD_SEC, 1);
          if (
            !options.loopSec &&
            next >= notes.length &&
            context.currentTime - startTime > endSec
          ) {
            if (options.durationSec) options.onTick?.(endSec);
            finish(END_FADE_SEC);
          }
        };

        let frame = 0;
        const tick = () => {
          const elapsed = Math.max(offset, context.currentTime - startTime);
          options.onTick?.(
            options.loopSec ? elapsed % options.loopSec : elapsed,
          );
          frame = requestAnimationFrame(tick);
        };

        const timer = setInterval(schedule, SCHEDULE_EVERY_MS);
        const finish = (fadeSec: number) => {
          clearInterval(timer);
          cancelAnimationFrame(frame);
          const now = context.currentTime;
          master.gain.setValueAtTime(MASTER_GAIN, now);
          master.gain.linearRampToValueAtTime(0, now + fadeSec);
          for (const source of sources) {
            source.stop(now + fadeSec);
          }
          setTimeout(() => master.disconnect(), fadeSec * 1000 + 200);
          if (stopCurrent === stop) {
            stopCurrent = null;
          }
          resolve();
        };

        const stop = () => finish(STOP_FADE_SEC);
        stopCurrent = stop;
        schedule();
        if (options.onTick) {
          frame = requestAnimationFrame(tick);
        }
      });
    },

    stop() {
      generation++;
      stopCurrent?.();
    },
  };
}
