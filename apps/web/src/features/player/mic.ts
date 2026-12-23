import {
  type BandSong,
  type FollowEvent,
  followEvents,
  type FollowState,
  type FollowStatus,
  tabNotes,
} from "@chordtune/audio";
import { type FollowSession, startFollowing } from "@chordtune/audio/browser";
import {
  barQuarters,
  parsePart,
  type SongPart,
  type TabBlock,
  timeline,
} from "@chordtune/chord-sheet";

import { beatScale, fromBars, type Scale, toBars } from "./sheet";

/** What the microphone hears, for one quiet line on the screen. */
export type Heard = {
  status: FollowStatus;
  chord: string | null;
  /** The chord the song waits for. */
  next: string | null;
};

export type MicFollower = {
  position(): number;
  seek(bar: number): void;
  stop(): void;
};

/** How fast the picture catches up with the ear, in seconds. */
const EASE_SEC = 0.12;
/** The ear is unsure by a hair all the time; the pointer does not step back for that. */
const BACK_BARS = 0.25;

/** What to listen for: the notes of the part on the screen, else the chords of the song. */
function listenTo(
  song: BandSong,
  part: SongPart | null,
): { events: FollowEvent[]; scale: Scale; mode: "chords" | "notes" } {
  const { tuning } = song.sound;
  if (part && part.strings.length > 0) {
    const { block } = parsePart(part);
    const { events, beats } = tabNotes(block, {
      capo: part.capo + tuning.shift,
      strings: part.strings,
    });
    if (events.length > 0) {
      return {
        events: events.map((event, id) => ({ ...event, id })),
        scale: blockScale(block, beats),
        mode: "notes",
      };
    }
  }
  const events = timeline(song.doc, song.rhythms);
  const heard = followEvents(events, song.rhythms, {
    capo: (song.sound.capo ?? 0) + tuning.shift,
    strings: tuning.strings,
  });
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

/** The player leads: the place in the song comes from the microphone. */
export async function followPlayer(
  song: BandSong,
  part: SongPart | null,
  fromBar: number,
  onHeard: (heard: Heard) => void,
): Promise<MicFollower> {
  const { events, scale, mode } = listenTo(song, part);
  let target = fromBar;
  let shown = fromBar;
  let last = performance.now();
  let key = "";

  const update = (state: FollowState) => {
    const bar = toBars(scale, state.beat);
    if (bar > target || target - bar > BACK_BARS) {
      target = bar;
    }
    const heard: Heard = {
      status: state.status,
      chord: state.heard.chord,
      next: events[state.eventId + 1]?.chord ?? null,
    };
    const nextKey = `${heard.status}:${heard.chord}:${heard.next}`;
    if (nextKey !== key) {
      key = nextKey;
      onHeard(heard);
    }
  };

  const session: FollowSession = await startFollowing({
    events,
    mode,
    capo: (song.sound.capo ?? 0) + song.sound.tuning.shift,
    tuning: part?.strings.length ? part.strings : song.sound.tuning.strings,
    bpm: song.bpm,
    onState: update,
  });
  const seek = (bar: number) => {
    const beat = fromBars(scale, bar) + 1e-6;
    session.seek(
      Math.max(
        0,
        events.findLastIndex((e) => e.beat <= beat),
      ),
    );
    target = bar;
    shown = bar;
  };
  if (fromBar > 0) {
    seek(fromBar);
  }

  return {
    position() {
      const now = performance.now();
      const step = 1 - Math.exp(-(now - last) / 1000 / EASE_SEC);
      last = now;
      shown =
        Math.abs(target - shown) > 1.5
          ? target
          : shown + (target - shown) * step;
      return shown;
    },
    seek,
    stop: () => session.stop(),
  };
}
