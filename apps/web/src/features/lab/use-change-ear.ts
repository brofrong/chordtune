"use client";

import { followEvents } from "@chordtune/audio";
import { type FollowSession, startFollowing } from "@chordtune/audio/browser";
import { parse, timeline } from "@chordtune/chord-sheet";
import { useCallback, useEffect, useRef, useState } from "react";

import type { LabSong } from "./lab-song";

/** Enough back and forth for a few minutes. */
const TIMES = 200;
/** Shown at once. */
const KEPT = 12;
/** Longer than this is a break, not a change. */
const BREAK_SEC = 8;

export type Ear = {
  on: boolean;
  /** Index of the chord it waits for: 0 or 1. */
  waits: number;
  /** Chords that came one after another. */
  count: number;
  /** Seconds from chord to chord, the last ones. */
  gaps: number[];
};

const OFF: Ear = { on: false, waits: 0, count: 0, gaps: [] };

/** Listens to two chords played in turn and times every change. */
export function useChangeEar(song: LabSong, from: string, to: string) {
  const [ear, setEar] = useState(OFF);
  const session = useRef<FollowSession | null>(null);
  const turn = useRef(0);

  const stop = useCallback(() => {
    turn.current++;
    session.current?.stop();
    session.current = null;
    setEar(OFF);
  }, []);

  /** Throws what the microphone throws. */
  const start = useCallback(async () => {
    const mine = ++turn.current;
    const { doc } = parse(`| \${${from}} | \${${to}} |\n`.repeat(TIMES));
    const { capo, tuning } = song.band.sound;
    const sounding = (capo ?? 0) + tuning.shift;
    const events = followEvents(timeline(doc, []), [], {
      capo: sounding,
      strings: tuning.strings,
    });
    let last = -1;
    let at = 0;
    const opened = await startFollowing({
      events,
      mode: "chords",
      capo: sounding,
      tuning: tuning.strings,
      bpm: song.band.bpm,
      onState: ({ eventId, status }) => {
        if (
          mine !== turn.current ||
          status !== "following" ||
          eventId <= last
        ) {
          return;
        }
        const now = performance.now() / 1000;
        const gap = now - at;
        const known = last >= 0 && gap < BREAK_SEC && eventId === last + 1;
        last = eventId;
        at = now;
        setEar((current) => ({
          on: true,
          waits: (eventId + 1) % 2,
          count: eventId + 1,
          gaps: known ? [...current.gaps, gap].slice(-KEPT) : current.gaps,
        }));
      },
    });
    if (mine !== turn.current) {
      opened.stop();
      return;
    }
    session.current = opened;
    setEar({ ...OFF, on: true });
  }, [song, from, to]);

  // Another pair of chords starts from nothing.
  useEffect(() => stop, [stop, song, from, to]);

  return { ear, start, stop };
}
