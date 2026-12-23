import {
  barBeats,
  type Rhythm,
  tabBeats,
  type TabBlock,
  type TimelineEvent,
} from "@chordtune/chord-sheet";

import { OPEN_STRING_MIDI } from "../guitar-synth";
import type { FollowEvent } from "./types";

export type FollowEventsOptions = {
  capo?: number;
  /** Open strings as MIDI notes, thickest first, that the frets of a tab are read against. */
  strings?: readonly number[];
};

/** Bar length in quarter notes when the song names no rhythm. */
const DEFAULT_BAR = 4;

/**
 * What the player will play, in order: the chords of a timeline as they are, tab blocks note by
 * note. Rests, ties and dead notes make no event; the note before them lasts longer.
 */
export function followEvents(
  timeline: readonly TimelineEvent[],
  rhythms: readonly Rhythm[],
  options: FollowEventsOptions = {},
): FollowEvent[] {
  const events: FollowEvent[] = [];
  let beat = 0;
  for (const item of timeline) {
    if (item.kind === "tab") {
      const notes = tabNotes(item.block, options);
      for (const note of notes.events) {
        events.push({
          id: events.length,
          beat: beat + note.beat,
          beats: note.beats,
          pitches: note.pitches,
          section: item.section,
          line: item.line,
        });
      }
      beat += notes.beats;
      continue;
    }
    const rhythm = rhythms.find(({ key }) => key === item.rhythm);
    const beats = item.length * (rhythm ? barBeats(rhythm.time) : DEFAULT_BAR);
    events.push({
      id: events.length,
      beat,
      beats,
      chord: item.chord,
      section: item.section,
      line: item.line,
    });
    beat += beats;
  }
  return events;
}

/** The notes of one tab as events from beat 0, and how long the whole block lasts. */
export function tabNotes(
  block: TabBlock,
  { capo = 0, strings = OPEN_STRING_MIDI }: FollowEventsOptions = {},
): {
  events: { beat: number; beats: number; pitches: number[] }[];
  beats: number;
} {
  const events: { beat: number; beats: number; pitches: number[] }[] = [];
  let end = 0;
  for (const { bar, beat, start, quarters } of tabBeats(block)) {
    end = start + quarters;
    const pitches = (block.bars[bar]?.beats[beat]?.notes ?? []).flatMap(
      ({ string, fret, tie, unreachable }) => {
        const open = strings[strings.length - string];
        return tie || unreachable || fret === "x" || open === undefined
          ? []
          : [open + fret + capo];
      },
    );
    const previous = events.at(-1);
    if (pitches.length > 0) {
      events.push({
        beat: start,
        beats: quarters,
        pitches: [...new Set(pitches)].sort((a, b) => a - b),
      });
    } else if (previous) {
      previous.beats = end - previous.beat;
    }
  }
  return { events, beats: end };
}
