"use client";

import { suggestPresets } from "@chordtune/audio";
import { useEffect } from "react";

import { setMuted, startGuitar, stopGuitar, wakeLiveRig } from "./live-rig";
import { isLive } from "./live-state";
import { toneActions } from "./tone-store";
import { useLiveState } from "./use-live";
import { useTone, useToneName } from "./use-tone";

export type SongForTone = {
  artist: string;
  title: string;
  /** Name of the part being played: «Соло», "Bass". */
  part?: string | null;
  tempo?: number | null;
};

/** Puts on the best preset for a song. */
function takeToneFor({ artist, title, part, tempo }: SongForTone) {
  const [best] = suggestPresets(
    { artist, song: title, instrument: part ?? undefined },
    1,
  );
  toneActions.takePreset(best.preset, tempo);
}

const actions = {
  takeToneFor,
  start(song?: SongForTone) {
    if (song) takeToneFor(song);
    return startGuitar();
  },
  stop: stopGuitar,
  setMuted,
};

/**
 * The live guitar for other pages: it keeps sounding while a song plays and when the page changes.
 *
 *   const rig = useLiveRig();
 *   <button onClick={() => rig.live ? rig.stop() : rig.start({ artist, title, part })}>
 *
 * The song page joins it with the band in `player/play-along.ts`.
 *
 * `start` has to run right in a tap. With a song it takes the best preset for it first; without
 * one the tone of last time sounds.
 */
export function useLiveRig() {
  const state = useLiveState();
  const tone = useTone();
  const toneName = useToneName(tone);
  useEffect(wakeLiveRig, []);
  return {
    ...actions,
    status: state.input,
    /** Taken by the browser: heard or muted. */
    live: isLive(state),
    muted: state.muted,
    error: state.error,
    latencyMs: state.latency?.total ?? null,
    toneName,
  };
}

/** Where «Мой звук» of a song leads. `part` is the id of a part. */
export function processorHref(song: { id: string }, partId?: string | null) {
  return {
    pathname: "/processor" as const,
    query: { song: song.id, ...(partId && { part: partId }) },
  };
}
