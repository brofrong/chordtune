import { tabBeats, type TabBlock, type TabNote } from "@chordtune/chord-sheet";

import { OPEN_STRING_MIDI } from "./guitar-synth";
import type { ScheduledNote } from "./strum-schedule";

const TAB_GAIN = 0.9;
const DEAD_GAIN = 0.8;
const PALM_MUTE_GAIN = 0.7;
/** A note reached by a hammer-on or a slide is not picked. */
const HAMMER_GAIN = 0.7;
const SLIDE_GAIN = 0.8;
/** The hand leaves at the end of the note; short notes give half their length to the slide. */
const SLIDE_SEC = 0.15;
/** Time from one bend point to the next, or less when the note is shorter. */
const BEND_SEC = 0.3;
const QUARTER_TONES = 2;

/**
 * Tab notes in time from the start of the block (repeats unrolled). Tied notes ring on, dead
 * notes and palm mute are muted, the targets of `h` and `sl` sound without a pick; a slide, a
 * bend and vibrato move the pitch of the note they are written on.
 */
export function scheduleTab(
  block: TabBlock,
  options: {
    bpm: number;
    capo?: number;
    strings?: readonly number[];
    /** Leave out the notes the capo made unplayable, for playing along rather than listening. */
    skipUnreachable?: boolean;
  },
): ScheduledNote[] {
  const quarterSec = 60 / options.bpm;
  const capo = options.capo ?? 0;
  const strings = options.strings ?? OPEN_STRING_MIDI;
  const notes: ScheduledNote[] = [];
  /** The note each string is sounding, for ties to act on. */
  const sounding = new Map<number, ScheduledNote>();
  let arriving = new Map<number, Arrival>();

  for (const { bar, beat: beatIndex, start, quarters } of tabBeats(block)) {
    const beat = block.bars[bar]?.beats[beatIndex];
    if (!beat) {
      continue;
    }
    const time = start * quarterSec;
    const length = quarters * quarterSec;
    // A hammer-on or slide reaches only the very next beat; a rest still counts as a beat,
    // so it must not carry over it to a later note.
    const arrivals = arriving;
    arriving = new Map();
    for (const written of beat.notes) {
      if (options.skipUnreachable && written.unreachable) {
        sounding.delete(written.string);
        continue;
      }
      let note = written.tie ? sounding.get(written.string) : undefined;
      if (!note) {
        if (written.tie) {
          continue;
        }
        const dead = written.fret === "x";
        const open = strings[strings.length - written.string] ?? strings[0];
        note = {
          time,
          midi: open + (written.fret === "x" ? 0 : written.fret) + capo,
          string: written.string,
          gain:
            (dead ? DEAD_GAIN : TAB_GAIN) *
            (beat.palmMute ? PALM_MUTE_GAIN : 1),
          muted: dead || beat.palmMute,
        };
        if (dead) {
          note.dead = true;
        } else {
          arrive(note, arrivals.get(written.string));
        }
        notes.push(note);
        sounding.set(written.string, note);
      }
      applyEffects(note, written, time - note.time, length);
      if (!note.dead && (written.effects.hammer || written.effects.slide)) {
        arriving.set(written.string, {
          from: note,
          length,
          slide: !!written.effects.slide,
        });
      }
    }
  }
  return notes;
}

export type Arrival = { from: ScheduledNote; length: number; slide: boolean };

export function arrive(note: ScheduledNote, arrival: Arrival | undefined) {
  if (!arrival) {
    return;
  }
  note.legato = true;
  note.gain *= arrival.slide ? SLIDE_GAIN : HAMMER_GAIN;
  if (arrival.slide) {
    const { from, length } = arrival;
    const end = note.time - from.time;
    const bend = from.bend ?? [];
    const leaving = bend.at(-1);
    const glide = Math.min(SLIDE_SEC, length / 2);
    from.bend = [
      ...bend,
      {
        time: Math.max(end - glide, leaving?.time ?? 0),
        semitones: leaving?.semitones ?? 0,
      },
      { time: end, semitones: note.midi - from.midi },
    ];
  }
}

export function applyEffects(
  note: ScheduledNote,
  { effects }: TabNote,
  at: number,
  length: number,
) {
  if (effects.vibrato) {
    note.vibrato = true;
  }
  if (effects.bend) {
    const steps = effects.bend.length - 1;
    const step = steps > 0 ? Math.min(BEND_SEC, length / steps) : 0;
    note.bend = [
      ...(note.bend ?? []),
      ...effects.bend.map((quarterTones, i) => ({
        time: at + i * step,
        semitones: quarterTones / QUARTER_TONES,
      })),
    ];
  }
}
