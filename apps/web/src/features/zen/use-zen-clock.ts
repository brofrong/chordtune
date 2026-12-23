"use client";

import { notesAtSpeed } from "@chordtune/audio";
import { createStrumPlayer, getAudioContext } from "@chordtune/audio/browser";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Part, Score } from "./breakdown";
import { advanceClock } from "./zen-clock";

/** Unlock Web Audio in the start gesture, before the count-in. */
export function unlockSound() {
  void getAudioContext().catch(() => {});
}

/** The notes from `start` to `end`, in the player's seconds: from 0, at the chosen speed. */
export function notesBetween(
  score: Pick<Score, "audio">,
  start: number,
  end: number,
  speed: number,
) {
  return notesAtSpeed(
    score.audio
      .filter((note) => note.time >= start - 1e-8 && note.time < end - 1e-8)
      .map((note) => ({ ...note, time: Math.max(0, note.time - start) })),
    speed,
  );
}

/**
 * The one clock of the player, in song seconds (as at 1×, so a new speed keeps the place). While
 * the guitar sounds the position comes from the audio player itself, so the picture cannot run
 * away from the sound; muted, it is counted frame by frame.
 */
export function useZenClock(
  score: Score,
  {
    playing,
    speed,
    muted,
    repeat,
  }: { playing: boolean; speed: number; muted: boolean; repeat: boolean },
) {
  const [time, setTime] = useState(0);
  const position = useRef(0);
  const [jump, setJump] = useState(0);
  const seek = useCallback((at: number) => {
    position.current = at;
    setTime(at);
    setJump((n) => n + 1);
  }, []);
  const now = useCallback(() => position.current, []);
  const loop: Part | undefined = repeat
    ? score.parts.findLast((part) => part.start <= time + 1e-8)
    : undefined;

  // `jump` restarts the sound from the new place
  useEffect(() => {
    if (!playing) {
      return;
    }
    const start = loop?.start ?? 0;
    const end = loop?.end ?? score.total;
    const durationSec = (end - start) / speed;
    const player = createStrumPlayer();
    let disposed = false;
    let frame = 0;
    const update = (at: number) => {
      if (disposed) {
        return;
      }
      position.current =
        loop && at >= end
          ? start + ((at - start) % (end - start))
          : Math.min(end, at);
      setTime(position.current);
    };

    // Muted practice, and browsers without Web Audio.
    const silent = () => {
      if (disposed) {
        return;
      }
      let last = performance.now();
      const tick = (at: number) => {
        update(advanceClock(position.current, at - last, speed));
        last = at;
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    if (muted) {
      silent();
    } else {
      player
        .play(notesBetween(score, start, end, speed), {
          durationSec,
          startSec: Math.max(0, position.current - start) / speed,
          loopSec: loop ? durationSec : undefined,
          onTick: (seconds) => update(start + seconds * speed),
        })
        .catch(silent);
    }
    return () => {
      disposed = true;
      player.stop();
      cancelAnimationFrame(frame);
    };
  }, [score, playing, speed, muted, loop, jump]);

  return { time, seek, now };
}
