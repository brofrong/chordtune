import {
  barQuarters,
  type SongPart,
  type TabBlock,
  type TabNote,
} from "@chordtune/chord-sheet";

import { OPEN_STRING_MIDI } from "../guitar-synth";
import { mulberry32 } from "../random";
import { applyEffects, type Arrival, arrive } from "../tab-schedule";
import type { BandClock } from "./clock";
import type { BandNote } from "./types";

const DEAD_GAIN = 0.8;
const PALM_MUTE_GAIN = 0.7;
/** The score has no dynamics, so beats lean on the meter and no two hits are the same. */
const BEAT_GAIN = [1, 0.95, 0.88];
const HUMAN_GAIN = 0.08;
/** Longest a plucked string that nobody stops is let ring. */
const RING_BARS = 1;
const EPSILON = 1e-6;

export type PartNotesOptions = {
  /** Plucked strings are not damped at the end of the written note, only at a rest or a new hit. */
  ring?: boolean;
};

/** Which bar of the source sounds in every bar of the song, repeats unrolled. */
export function partBars(block: TabBlock): number {
  return block.playOrder.length;
}

/**
 * Notes of a part in seconds of `clock`. Every bar starts with its bar of the song, whatever the
 * lengths of the notes before it add up to.
 */
export function partNotes(
  part: Pick<SongPart, "strings" | "capo" | "instrument">,
  block: TabBlock,
  clock: Pick<BandClock, "secAtBar">,
  { ring = false }: PartNotesOptions = {},
): BandNote[] {
  const strings = part.strings.length ? part.strings : OPEN_STRING_MIDI;
  const rng = mulberry32(block.playOrder.length + strings.length);
  const notes: BandNote[] = [];
  /** What each string or, without strings, each pitch is sounding. */
  const sounding = new Map<number, BandNote>();
  /** Strings left to ring until something stops them, with the latest moment for it. */
  let ringing: BandNote[] = [];
  let arriving = new Map<number, Arrival>();

  block.playOrder.forEach((index, bar) => {
    const source = block.bars[index];
    if (!source) {
      return;
    }
    const length = barQuarters(source.time ?? block.time);
    let quarters = 0;
    for (const beat of source.beats) {
      const from = quarters / length;
      quarters += beat.quarters;
      if (from > 1 - EPSILON) {
        break;
      }
      const time = clock.secAtBar(bar + from);
      const end = clock.secAtBar(bar + Math.min(1, quarters / length));
      const arrivals = arriving;
      arriving = new Map();
      const kept = new Set<number>();

      for (const written of beat.notes) {
        const key = written.pitch ?? -written.string;
        let note = written.tie ? sounding.get(key) : undefined;
        if (!note) {
          if (written.tie) {
            continue;
          }
          note = hit(written, time, end);
          note.gain *= meterGain(quarters - beat.quarters, rng);
          if (beat.palmMute) {
            note.muted = true;
            note.gain *= PALM_MUTE_GAIN;
          }
          if (!note.dead && written.pitch === undefined) {
            arrive(note, arrivals.get(written.string));
          }
          const before = sounding.get(key);
          if (before) {
            before.end = Math.min(before.end, time);
          }
          notes.push(note);
          sounding.set(key, note);
        }
        note.end = end;
        kept.add(key);
        applyEffects(note, written, time - note.time, end - time);
        if (!note.dead && (written.effects.hammer || written.effects.slide)) {
          arriving.set(written.string, {
            from: note,
            length: end - time,
            slide: !!written.effects.slide,
          });
        }
        if ((ring || beat.letRing) && !note.muted) {
          note.end = Math.max(end, clock.secAtBar(bar + from + RING_BARS));
          ringing.push(note);
        }
      }

      if (!beat.notes.length) {
        // A rest is a hand on the strings, unless the score says to let them ring.
        if (!beat.letRing) {
          for (const note of ringing) {
            note.end = Math.min(note.end, Math.max(time, note.time));
          }
          ringing = [];
        }
        sounding.clear();
      } else {
        ringing = ringing.filter((note) => note.end > time);
      }
    }
  });

  return notes.sort((a, b) => a.time - b.time);

  function hit(written: TabNote, time: number, end: number): BandNote {
    const dead = written.fret === "x" && written.pitch === undefined;
    const open = strings[strings.length - written.string] ?? strings[0];
    return {
      time,
      end,
      midi:
        written.pitch ??
        open + (written.fret === "x" ? 0 : written.fret) + part.capo,
      string: written.string,
      gain: dead ? DEAD_GAIN : 1,
      muted: dead,
      ...(dead && { dead: true as const }),
    };
  }
}

function meterGain(quarter: number, rng: () => number): number {
  const level =
    quarter < EPSILON
      ? 0
      : Math.abs(quarter - Math.round(quarter)) < EPSILON
        ? 1
        : 2;
  return BEAT_GAIN[level] * (1 + (rng() - 0.5) * HUMAN_GAIN);
}
