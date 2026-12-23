"use client";

import { useCallback, useEffect, useState } from "react";

import { isPlayerView, type PlayerView } from "@/features/player/views";

const MAX_CAPO = 12;
const MAX_TRANSPOSE = 11;

/** The listener's choices for one song, kept on this device. `null` means «as the author». */
export type SongSettings = {
  capo: number | null;
  /** Semitones the whole song is moved by. */
  transpose: number;
  /** Strummed, with easy chords. */
  simple: boolean;
  view: PlayerView | null;
  /** Id of the part on the screen; `chords` is the strumming. */
  part: string | null;
  /** Tone of the listener's own guitar for a part: a preset's id or their own tone's. */
  tones: Readonly<Record<string, string>>;
};

export const DEFAULT_SETTINGS: SongSettings = {
  capo: null,
  transpose: 0,
  simple: false,
  view: null,
  part: null,
  tones: {},
};

export const songSettingsKey = (id: string) => `chordtune.song.${id}`;

const readTones = (value: unknown): SongSettings["tones"] =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).filter(([, id]) => typeof id === "string"),
      )
    : {};

const isInt = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max;

export function readSongSettings(raw: string | null): SongSettings {
  if (!raw) {
    return DEFAULT_SETTINGS;
  }
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return DEFAULT_SETTINGS;
    }
    const { capo, transpose, simple, view, part, tones } = data as Record<
      string,
      unknown
    >;
    return {
      capo: isInt(capo, 0, MAX_CAPO) ? capo : null,
      transpose: isInt(transpose, -MAX_TRANSPOSE, MAX_TRANSPOSE)
        ? transpose
        : 0,
      simple: simple === true,
      view: isPlayerView(view) ? view : null,
      part: typeof part === "string" ? part : null,
      tones: readTones(tones),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Starts empty so the prerendered HTML matches, then loads the saved choice. */
export function useSongSettings(id: string) {
  const [settings, setSettings] = useState<SongSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    try {
      setSettings(readSongSettings(localStorage.getItem(songSettingsKey(id))));
    } catch {
      setSettings(DEFAULT_SETTINGS);
    }
  }, [id]);

  const update = useCallback(
    (
      patch:
        | Partial<SongSettings>
        | ((current: SongSettings) => Partial<SongSettings>),
    ) => {
      setSettings((current) => {
        const next = {
          ...current,
          ...(typeof patch === "function" ? patch(current) : patch),
        };
        try {
          localStorage.setItem(songSettingsKey(id), JSON.stringify(next));
        } catch {
          // storage can be unavailable in private mode
        }
        return next;
      });
    },
    [id],
  );

  return [settings, update] as const;
}
