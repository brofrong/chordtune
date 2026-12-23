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
  /** Evens out chords and single notes, which would otherwise be far apart in loudness. */
  level: number;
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
  const arrangement = arrangeTracks(song);
  const heard = arrangement.tracks.filter(({ muted }) => !muted).length;
  const gain = bandLevel(heard);
  for (const track of arrangement.tracks) {
    track.level *= gain;
  }
  return arrangement;
}

function arrangeTracks(song: BandSong): Arrangement {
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

  const pans = spread(song.parts);
  const rock = song.parts.some((part) => defaultPreset(part) !== null);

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
              level: chordLevel(strummed),
              muted: parts.some(
                ({ part, block }) =>
                  part.instrument === "guitar" && block.bars.length > 0,
              ),
              notes: strummed,
            },
          ]
        : []),
      ...parts.map(({ part, block }) => {
        const plain = soundOf(part);
        const sound = plain === "drums" && rock ? "drums-rock" : plain;
        const preset = part.preset ?? defaultPreset(part);
        const notes = partNotes(part, block, clock, {
          // Chords through a distorted amp turn to mud when they run into each other.
          ring: sound === "guitar" || (sound === "electric" && !preset),
        });
        return {
          id: part.id,
          instrument: part.instrument,
          name: part.name,
          sound,
          volume: part.volume,
          pan: pans.get(part.id) ?? part.pan,
          preset,
          level: part.instrument === "drums" ? 1 : chordLevel(notes),
          muted: false,
          notes,
        };
      }),
    ],
  };
}

/**
 * A transcription leaves everything in the middle, where parts cover each other. Bass, drums and
 * the voice stay there; guitars and the rest step aside. A pan somebody chose is kept.
 */
function spread(parts: BandSong["parts"]): Map<string, number> {
  const pans = new Map<string, number>();
  if (parts.length < 3 || parts.some(({ pan }) => pan !== 0)) {
    return pans;
  }
  const guitars = parts.filter(({ instrument }) => instrument === "guitar");
  const others = parts.filter(
    ({ instrument }) => instrument === "piano" || instrument === "other",
  );
  for (const [group, first, width] of [
    [guitars, -1, guitars.length > 1 ? 0.45 : 0.2],
    [others, 1, 0.3],
  ] as const) {
    group.forEach(({ id }, i) =>
      pans.set(id, (i % 2 ? -first : first) * width),
    );
  }
  return pans;
}

const FULL_BAND = 6;
const MAX_BAND_GAIN = 1.6;

/** Two guitars alone may each be louder than in a full band, so songs are about equally loud. */
function bandLevel(tracks: number): number {
  return Math.min(MAX_BAND_GAIN, (FULL_BAND / Math.max(1, tracks)) ** 0.6);
}

/** Notes of a strum count as one hit. */
const TOGETHER_SEC = 0.02;
/** Three notes at once are quieter than three times one, but not by all of it. */
const CROWD = 0.3;

function chordLevel(notes: readonly BandNote[]): number {
  let hits = 0;
  let last = -Infinity;
  for (const { time } of notes) {
    if (time - last > TOGETHER_SEC) {
      hits++;
    }
    last = time;
  }
  return hits ? (notes.length / hits) ** -CROWD : 1;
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
