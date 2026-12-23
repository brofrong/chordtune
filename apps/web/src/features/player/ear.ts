import {
  type BandSong,
  type FollowEvent,
  followEvents,
  tabNotes,
} from "@chordtune/audio";
import {
  barQuarters,
  chordTones,
  parseChord,
  parsePart,
  type SongPart,
  type TabBlock,
  timeline,
} from "@chordtune/chord-sheet";

import { beatScale, type Scale } from "./sheet";

export type Ear = {
  events: FollowEvent[];
  scale: Scale;
  mode: "chords" | "notes";
};

/** Different notes that make a chord out of a bar, whether struck together or one by one. */
const CHORD_NOTES = 2;
/** The rest may be passing notes. */
const CHORD_SHARE = 0.6;

/**
 * Whether the part mostly plays the chords of the song, strummed or picked. The ear knows a chord
 * much better than the single notes of it, which sound alike in every verse.
 */
export function outlinesChords(
  notes: readonly Omit<FollowEvent, "id">[],
  chords: readonly FollowEvent[],
  shift: number,
): boolean {
  let played = 0;
  let outlined = 0;
  for (const { beat, beats, chord } of chords) {
    const parsed = chord ? parseChord(chord) : null;
    const pitches = notes
      .filter((note) => note.beat >= beat - 1e-6 && note.beat < beat + beats)
      .flatMap((note) => note.pitches ?? []);
    if (!parsed || pitches.length === 0) {
      continue;
    }
    played++;
    const { root, intervals } = chordTones(parsed);
    const tones = new Set(
      intervals.map((interval) => (root + interval + shift + 120) % 12),
    );
    const inside = pitches.filter((pitch) => tones.has(pitch % 12));
    if (
      new Set(inside.map((pitch) => pitch % 12)).size >= CHORD_NOTES &&
      inside.length >= pitches.length * CHORD_SHARE
    ) {
      outlined++;
    }
  }
  return played > 0 && outlined >= played / 2;
}

/** What to listen for: the chords of the song, or the notes of a part that goes its own way. */
export function listenTo(song: BandSong, part: SongPart | null): Ear {
  const { tuning } = song.sound;
  const events = timeline(song.doc, song.rhythms);
  const capo = (song.sound.capo ?? 0) + tuning.shift;
  const heard = followEvents(events, song.rhythms, {
    capo,
    strings: tuning.strings,
  });
  if (part && part.strings.length > 0) {
    const { block } = parsePart(part);
    // A part's strings are what they sound; the tuning's shift is already in them.
    const { events: notes, beats } = tabNotes(block, {
      capo: part.capo,
      strings: part.strings,
    });
    if (notes.length > 0 && !outlinesChords(notes, heard, capo)) {
      return {
        events: notes.map((event, id) => ({ ...event, id })),
        scale: blockScale(block, beats),
        mode: "notes",
      };
    }
  }
  return {
    events: heard,
    scale: beatScale(events, song.rhythms),
    mode: heard.every((event) => !event.chord) ? "notes" : "chords",
  };
}

function blockScale(block: TabBlock, beats: number): Scale {
  const bars = [0];
  const values = [0];
  let at = 0;
  for (const index of block.playOrder) {
    at +=
      block.bars[index]?.beats.reduce((sum, beat) => sum + beat.quarters, 0) ??
      barQuarters(block.time);
    bars.push(bars.length);
    values.push(at);
  }
  return bars.length > 1
    ? { bars, values }
    : { bars: [0, 1], values: [0, beats] };
}
