"use client";

import type { Tuning } from "@chordtune/audio";
import { type MotionValue, useMotionValue, useSpring } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { successHaptic } from "@/lib/haptics";

import type { FrameStore } from "./frame-store";
import { computeReading, type TuneZone, tuneZone } from "./reading";
import { TunedTracker } from "./tuned-tracker";

/** Silence for this long and the reading is shown as the last one, not a live one. */
const QUIET_AFTER_MS = 500;

/** What the screen shows of the last note; it stays there until the next one. */
export type ReadingView = {
  midi: number;
  stringIndex: number | null;
  heardMidi: number | null;
  zone: TuneZone;
  direction: "up" | "down";
  /** In the green zone and staying there: the string is about to count as tuned. */
  holding: boolean;
  /** The string sounds right now. */
  live: boolean;
};

export type TunerReading = {
  /** Null until the first note. */
  view: ReadingView | null;
  cents: MotionValue<number>;
  frequency: MotionValue<number>;
  level: MotionValue<number>;
  tuned: ReadonlySet<number>;
};

function sameView(a: ReadingView | null, b: ReadingView): boolean {
  return (
    a != null &&
    (Object.keys(b) as (keyof ReadingView)[]).every((key) => a[key] === b[key])
  );
}

/**
 * Turns raw frames into what the screen shows. Continuous values (marker, Hz, level) go through
 * motion values; React state only changes when a discrete part of the reading does.
 */
export function useTunerReading(
  store: FrameStore,
  tuning: Tuning,
  lockedIndex: number | null,
  a4: number,
): TunerReading {
  const cents = useSpring(0, { stiffness: 260, damping: 28, mass: 0.7 });
  const frequency = useMotionValue(0);
  const level = useSpring(0, { stiffness: 400, damping: 40 });
  const [view, setView] = useState<ReadingView | null>(null);
  const [tuned, setTuned] = useState<ReadonlySet<number>>(() => new Set());
  const viewRef = useRef<ReadingView | null>(null);
  const tunedRef = useRef<ReadonlySet<number>>(tuned);

  // Another tuning or another string to listen for starts from a clean screen.
  useEffect(() => {
    viewRef.current = null;
    setView(null);
  }, [tuning, lockedIndex]);
  useEffect(() => {
    tunedRef.current = new Set();
    setTuned(tunedRef.current);
  }, [tuning]);

  useEffect(() => {
    let lastVoicedAt = Number.NEGATIVE_INFINITY;
    const tracker = new TunedTracker();

    const publish = (next: ReadingView) => {
      if (!sameView(viewRef.current, next)) {
        viewRef.current = next;
        setView(next);
      }
    };
    const mark = (index: number, done: boolean) => {
      if (tunedRef.current.has(index) === done) {
        return;
      }
      const next = new Set(tunedRef.current);
      if (done) {
        next.add(index);
        successHaptic();
      } else {
        next.delete(index);
      }
      tunedRef.current = next;
      setTuned(next);
    };

    return store.subscribe((frame) => {
      const now = performance.now();
      level.set(Math.min(1, Math.sqrt(frame.level) * 4));
      const last = viewRef.current;
      const reading = computeReading(
        frame,
        tuning,
        lockedIndex,
        a4,
        last?.stringIndex ?? null,
      );

      if (reading == null) {
        tracker.feed(null, 0, now);
        if (last?.live && now - lastVoicedAt > QUIET_AFTER_MS) {
          // A hold cut short by silence was not a hold.
          const { stringIndex } = last;
          const kept = stringIndex == null || tunedRef.current.has(stringIndex);
          publish({ ...last, live: false, holding: last.holding && kept });
        }
        return;
      }

      // After a pause or on another string the marker starts where the note is.
      if (
        now - lastVoicedAt > QUIET_AFTER_MS ||
        last?.stringIndex !== reading.stringIndex ||
        last.midi !== reading.midi
      ) {
        cents.jump(reading.cents);
      } else {
        cents.set(reading.cents);
      }
      lastVoicedAt = now;
      frequency.set(reading.frequency);

      // Chromatic mode has no strings to tick off, but the green moment is the same.
      const done = tracker.feed(reading.stringIndex ?? 0, reading.cents, now);
      if (reading.stringIndex != null) {
        const slipped = tracker.slipped(now);
        if (done != null) {
          mark(done, true);
        } else if (slipped != null) {
          mark(slipped, false);
        }
      }

      const zone = tuneZone(
        reading.cents,
        last?.midi === reading.midi ? last.zone : null,
      );
      publish({
        midi: reading.midi,
        stringIndex: reading.stringIndex,
        heardMidi: reading.heardMidi,
        zone,
        direction: reading.cents < 0 ? "up" : "down",
        holding: tracker.holding && zone === "in",
        live: true,
      });
    });
  }, [store, tuning, lockedIndex, a4, cents, frequency, level]);

  return { view, cents, frequency, level, tuned };
}
