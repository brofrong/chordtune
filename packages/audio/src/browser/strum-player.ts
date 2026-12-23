import { midiToHz } from "../pitch";
import { pitchCurve } from "../pitch-curve";
import {
  renderString,
  STRING_RATE,
  STRING_RING_SEC,
  type StringTouch,
} from "../string-synth";
import type { ScheduledNote } from "../strum-schedule";
import { getAudioContext } from "./audio-context";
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
const TAKES = 3;
/** No hand hits twice the same. */
const HIT_VARIATION = 0.1;
/** Brightness of a plain hit, and how fast it grows with the force. */
const HIT_HZ = 4900;
const HIT_BRIGHTNESS = 1.8;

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

function touchOf(note: ScheduledNote): StringTouch {
  if (note.dead) {
    return note.dampAll ? "slap" : "dead";
  }
  if (note.muted) {
    return "palm";
  }
  return note.legato ? "legato" : "pick";
}

function stringBuffer(
  context: AudioContext,
  note: ScheduledNote,
  take: number,
): AudioBuffer {
  const touch = touchOf(note);
  const midi = touch === "slap" ? 0 : note.midi;
  const key = `${midi}:${touch}:${take}`;
  let buffer = buffers.get(key);
  if (!buffer) {
    const samples = renderString(midiToHz(midi), { touch, take });
    buffer = context.createBuffer(1, samples.length, STRING_RATE);
    buffer.copyToChannel(samples, 0);
    buffers.set(key, buffer);
  }
  return buffer;
}

/** Keep the rotation for each articulation going across loop boundaries. */
function takesOf(
  notes: readonly ScheduledNote[],
  hits: Map<string, number>,
): number[] {
  return notes.map((note) => {
    const key = `${note.string}:${touchOf(note)}`;
    const hit = hits.get(key) ?? 0;
    hits.set(key, hit + 1);
    return hit % TAKES;
  });
}

/**
 * Plays scheduled string hits with look-ahead scheduling: every 50 ms the notes of the next
 * 200 ms are handed to the AudioContext, so timing does not depend on the main thread.
 */
export function createStrumPlayer(): StrumPlayer {
  let generation = 0;
  let stopCurrent: (() => void) | null = null;

  return {
    async play(notes, options = {}) {
      const request = ++generation;
      stopCurrent?.();
      const context = await getAudioContext();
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
            stringBuffer(context, notes[rendered], takes[rendered]);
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

          const gain = context.createGain();
          gain.gain.setValueAtTime(force, when);
          gain.connect(master);
          const tone = context.createBiquadFilter();
          tone.type = "lowpass";
          // The short scrape of a muted string should cut through even on a soft tap.
          tone.frequency.value = note.dead
            ? 5100
            : HIT_HZ * force ** HIT_BRIGHTNESS;
          tone.connect(gain);

          const source = context.createBufferSource();
          source.buffer = stringBuffer(context, note, takes[index]);
          pitchCurve(note, STRING_RING_SEC).forEach(({ time, rate }, i) => {
            if (i === 0) {
              source.playbackRate.setValueAtTime(rate, when + time);
            } else {
              source.playbackRate.linearRampToValueAtTime(rate, when + time);
            }
          });
          source.connect(tone);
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
