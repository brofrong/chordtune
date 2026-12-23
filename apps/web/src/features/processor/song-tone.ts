"use client";

import {
  type PresetSuggestion,
  rigPreset,
  suggestPresets,
} from "@chordtune/audio";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { type ArrangementView, useTRPC } from "@/lib/trpc";

import { toneActions, wakeTone } from "./tone-store";

export type SongPartChoice = { id: string; name: string };
export type SongTones = {
  id: string;
  title: string;
  artist: string;
  tempo: number | null;
  /** Parts a guitar or a bass can play. Empty when the song has only chords. */
  parts: readonly SongPartChoice[];
  part: string | null;
  suggestions: readonly PresetSuggestion[];
};

/** Parts for a song that lists none; their ids name the instrument for the suggestions. */
export const GENERIC_PARTS = ["lead", "rhythm", "bass"] as const;
export const isGenericPart = (
  id: string,
): id is (typeof GENERIC_PARTS)[number] =>
  (GENERIC_PARTS as readonly string[]).includes(id);

export function songTones(
  song: Pick<ArrangementView, "id" | "song" | "artist" | "tempo" | "parts">,
  partId: string | null,
): SongTones {
  const played = (song.parts ?? []).filter(
    ({ instrument }) => instrument === "guitar" || instrument === "bass",
  );
  const own = played.find(({ id }) => id === partId);
  const generic = partId && isGenericPart(partId) ? partId : null;
  const part = own ?? (generic ? undefined : played[0]);
  const instrument = part
    ? part.instrument === "bass"
      ? `${part.name} bass`
      : part.name
    : (generic ?? "rhythm");
  const suggestions = suggestPresets(
    { artist: song.artist.name, song: song.song.title, instrument },
    6,
  );
  // What the author gave the part is the first choice.
  const chosen = part?.preset ? rigPreset(part.preset) : undefined;
  return {
    id: song.id,
    title: song.song.title,
    artist: song.artist.name,
    tempo: song.tempo,
    parts: played.map(({ id, name }) => ({ id, name })),
    part: part?.id ?? generic ?? "rhythm",
    suggestions: chosen
      ? [
          { preset: chosen, reason: "song" as const },
          ...suggestions.filter(({ preset }) => preset !== chosen),
        ]
      : suggestions,
  };
}

const TAKEN_KEY = "chordtune.processor.song";

/** The song page has put a tone on for this part: the processor opens with it as it is. */
export function keepSongTone({ id, part }: Pick<SongTones, "id" | "part">) {
  try {
    sessionStorage.setItem(TAKEN_KEY, `${id}/${part}`);
  } catch {
    // Then the processor takes the best one again.
  }
}

/**
 * The song from `/processor?song=…&part=…`. Its best preset is put on once for the visit: coming
 * back or reloading must not throw away what has been turned since.
 */
export function useSongTones(): SongTones | null {
  const params = useSearchParams();
  const id = params.get("song");
  const trpc = useTRPC();
  const { data } = useQuery({
    ...trpc.arrangements.byId.queryOptions({ id: id ?? "" }),
    enabled: Boolean(id),
  });
  const tones = data && id ? songTones(data, params.get("part")) : null;

  const taken = tones && `${tones.id}/${tones.part}`;
  const best = tones?.suggestions[0]?.preset.id;
  const tempo = tones?.tempo;
  useEffect(() => {
    const preset = rigPreset(best ?? "");
    if (!taken || !preset) return;
    try {
      if (sessionStorage.getItem(TAKEN_KEY) === taken) return;
      sessionStorage.setItem(TAKEN_KEY, taken);
    } catch {
      // Without the storage it is put on at every visit.
    }
    wakeTone();
    toneActions.takePreset(preset, tempo);
  }, [taken, best, tempo]);

  return tones;
}
