"use client";

import { isChord } from "@chordtune/chord-sheet";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "chordtune.known-chords";

/** What the picker offers, in the order people learn them. */
export const OPEN_CHORDS =
  "Em Am E A D Dm C G E7 A7 D7 G7 C7 B7 Em7 Am7 Dm7 Cadd9 Fmaj7 Dsus2 Dsus4 Asus2 Asus4".split(
    " ",
  );
export const BARRE_CHORDS =
  "F Fm F# F#m Gm G# G#m A# A#m B Bm Cm C# C#m D# D#m".split(" ");

const NONE: string[] = [];
const listeners = new Set<() => void>();
let known: string[] | null = null;

export function parseKnown(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value)
      ? value.filter(
          (item): item is string => typeof item === "string" && isChord(item),
        )
      : NONE;
  } catch {
    return NONE;
  }
}

function read(): string[] {
  if (!known) {
    try {
      known = parseKnown(localStorage.getItem(STORAGE_KEY));
    } catch {
      // Storage can be unavailable in private mode: the choice then lives until a reload.
      known = NONE;
    }
  }
  return known;
}

function write(chords: string[]) {
  known = chords;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chords));
  } catch {
    // See `read`.
  }
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The chords the player knows, kept on this device. */
export function useKnownChords() {
  const chords = useSyncExternalStore(subscribe, read, () => NONE);
  return { chords, setChords: write };
}
