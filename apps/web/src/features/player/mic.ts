import {
  type BandSong,
  type FollowState,
  type FollowStatus,
} from "@chordtune/audio";
import { type FollowSession, startFollowing } from "@chordtune/audio/browser";
import type { SongPart } from "@chordtune/chord-sheet";

import { listenTo } from "./ear";
import { fromBars, toBars } from "./sheet";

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

/** The player leads: the place in the song comes from the microphone. */
export async function followPlayer(
  song: BandSong,
  part: SongPart | null,
  fromBar: number,
  onHeard: (heard: Heard) => void,
  /** A guitar that is already open; the microphone otherwise. */
  source: AudioNode | null = null,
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
    tuning:
      mode === "notes" && part?.strings.length
        ? part.strings
        : song.sound.tuning.strings,
    bpm: song.bpm,
    onState: update,
    ...(source && { source }),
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
