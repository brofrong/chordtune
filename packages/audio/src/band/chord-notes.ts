import { chordKey, type TimelineEvent } from "@chordtune/chord-sheet";

import { STRING_RING_SEC } from "../string-synth";
import { eventSeconds, scheduleNotes } from "../strum-schedule";
import { voicingFor } from "../voicing";
import type { BandClock } from "./clock";
import type { BandNote, BandSong } from "./types";

/** The strumming and the tabs written in the text, in seconds of `clock`. */
export function chordNotes(
  events: readonly TimelineEvent[],
  { rhythms, bpm, sound }: Pick<BandSong, "rhythms" | "bpm" | "sound">,
  clock: Pick<BandClock, "secAtBar">,
): BandNote[] {
  const { capo, tuning, voicings } = sound;
  const options = {
    bpm,
    capo: (capo ?? 0) + tuning.shift,
    strings: tuning.strings,
    voicing: (chord: string) => {
      const key = chordKey(chord);
      return (
        (key ? voicings[key] : undefined) ?? voicingFor(chord, tuning.strings)
      );
    },
  };
  const notes = events.flatMap((event) => {
    const [{ end: written }] = eventSeconds([event], rhythms, bpm);
    const start = clock.secAtBar(event.start);
    const scale =
      (clock.secAtBar(event.start + event.length) - start) / written;
    return scheduleNotes([event], rhythms, options).map((note) => ({
      ...note,
      time: start + note.time * scale,
      end: 0,
    }));
  });
  return dampStrings(notes.sort((a, b) => a.time - b.time));
}

/**
 * Works out when every string stops: at a new hit on it, a palm across all of them, or a chord
 * where it plays something else.
 */
function dampStrings(notes: BandNote[]): BandNote[] {
  const ringing = new Map<number, BandNote>();
  for (const note of notes) {
    note.end = note.time + STRING_RING_SEC;
    for (const [string, last] of ringing) {
      const changed =
        note.shape && note.shape[note.shape.length - string] !== last.midi;
      if (note.dampAll || changed || string === note.string) {
        last.end = Math.min(last.end, note.time);
        ringing.delete(string);
      }
    }
    if (!note.dead) {
      ringing.set(note.string, note);
    }
  }
  return notes;
}
