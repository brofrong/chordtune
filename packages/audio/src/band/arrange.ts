import {
  parsePart,
  type PartInstrument,
  type TabBlock,
  timeline,
} from "@chordtune/chord-sheet";

import { chordNotes } from "./chord-notes";
import {
  type BandClock,
  recordingClock,
  type SongTime,
  songTime,
} from "./clock";
import { partBars, partNotes } from "./part-notes";
import { defaultPreset, type SoundId, soundOf } from "./sounds";
import { type BandNote, type BandSong, CHORDS_TRACK } from "./types";

export type ArrangedTrack = {
  id: string;
  /** `null` for the strumming from the text. */
  instrument: PartInstrument | null;
  name: string;
  sound: SoundId;
  volume: number;
  pan: number;
  preset: string | null;
  muted: boolean;
  /** Sorted by time, in seconds of the song's own clock. */
  notes: BandNote[];
};

export type Arrangement = {
  time: SongTime;
  /** The original's time; `null` when its bars are not known. */
  recording: BandClock | null;
  tracks: ArrangedTrack[];
};

const DEFAULT_VOLUME = 0.8;

/** Everything there is to know about a song before a sound is made. */
export function arrange(song: BandSong): Arrangement {
  const events = timeline(song.doc, song.rhythms);
  const parts = song.parts.map((part) => ({
    part,
    block: parsePart(part).block,
  }));
  const longest = parts.reduce<TabBlock | null>(
    (best, { block }) =>
      !best || partBars(block) > partBars(best) ? block : best,
    null,
  );
  const time = songTime(events, song.rhythms, {
    bpm: song.bpm,
    partBars: longest ? partBars(longest) : 0,
    partTime: longest?.time,
    odd: oddBars(longest),
  });
  const { clock } = time;
  const strummed = chordNotes(events, song, clock);
  const barStarts = song.recording?.barStarts ?? [];

  return {
    time,
    recording:
      barStarts.length > 1
        ? recordingClock(barStarts, clock.durationBars)
        : null,
    tracks: [
      ...(strummed.length
        ? [
            {
              id: CHORDS_TRACK,
              instrument: null,
              name: "",
              sound: "guitar" as const,
              volume: DEFAULT_VOLUME,
              pan: 0,
              preset: null,
              muted: parts.some(
                ({ part, block }) =>
                  part.instrument === "guitar" && block.bars.length > 0,
              ),
              notes: strummed,
            },
          ]
        : []),
      ...parts.map(({ part, block }) => {
        const sound = soundOf(part);
        const preset = part.preset ?? defaultPreset(part);
        return {
          id: part.id,
          instrument: part.instrument,
          name: part.name,
          sound,
          volume: part.volume,
          pan: part.pan,
          preset,
          muted: false,
          notes: partNotes(part, block, clock, {
            // Chords through a distorted amp turn to mud when they run into each other.
            ring: sound === "guitar" || (sound === "electric" && !preset),
          }),
        };
      }),
    ],
  };
}

function oddBars(block: TabBlock | null) {
  const odd = new Map<number, readonly [number, number]>();
  block?.playOrder.forEach((index, bar) => {
    const time = block.bars[index]?.time;
    if (time) {
      odd.set(bar, time);
    }
  });
  return odd;
}
