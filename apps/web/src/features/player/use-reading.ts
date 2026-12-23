"use client";

import { useCallback, useEffect, useState } from "react";

const KEY = "chordtune.reading";
const SCALES = [0.85, 1, 1.15, 1.3, 1.5] as const;
const NORMAL = 1;

type Reading = { step: number; shapes: boolean | null };

export function readReading(raw: string | null): Reading {
  try {
    const data = JSON.parse(raw ?? "null") as Partial<Reading> | null;
    return {
      step:
        Number.isInteger(data?.step) && SCALES[data?.step ?? -1] !== undefined
          ? (data?.step ?? NORMAL)
          : NORMAL,
      shapes: typeof data?.shapes === "boolean" ? data.shapes : null,
    };
  } catch {
    return { step: NORMAL, shapes: null };
  }
}

/** Size of the text and the shapes beside it: one choice a device, for every song. */
export function useReading() {
  const [reading, setReading] = useState<Reading>({
    step: NORMAL,
    shapes: null,
  });
  // There is room for the shapes beside the song on a computer only.
  const [wide, setWide] = useState(false);

  useEffect(() => {
    setWide(window.matchMedia("(min-width: 1024px)").matches);
    try {
      setReading(readReading(localStorage.getItem(KEY)));
    } catch {
      // ignore unreadable storage
    }
  }, []);

  const update = useCallback((patch: Partial<Reading>) => {
    setReading((current) => {
      const next = { ...current, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // storage can be unavailable in private mode
      }
      return next;
    });
  }, []);

  return {
    textScale: SCALES[reading.step] ?? 1,
    textStep: { value: reading.step, min: 0, max: SCALES.length - 1 },
    setTextStep: (step: number) => update({ step }),
    shapes: reading.shapes ?? wide,
    setShapes: (shapes: boolean) => update({ shapes }),
  };
}
