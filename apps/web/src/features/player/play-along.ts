"use client";

import { CHORDS_TRACK, RIG_MAX_TEMPO, RIG_MIN_TEMPO } from "@chordtune/audio";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import {
  cleanGuitar,
  setMuted,
  startGuitar,
  stopGuitar,
  wakeLiveRig,
} from "@/features/processor/live-rig";
import { isLive, liveStore } from "@/features/processor/live-state";
import type { OwnTone } from "@/features/processor/own-tones";
import {
  keepSongTone,
  type SongTones,
  songTones,
} from "@/features/processor/song-tone";
import { toneNow } from "@/features/processor/tone-history";
import {
  toneActions,
  toneStore,
  wakeTone,
} from "@/features/processor/tone-store";
import { useLiveState } from "@/features/processor/use-live";
import { useTone, useToneName } from "@/features/processor/use-tone";
import type { ArrangementView } from "@/lib/trpc";

import type { SongPlayer } from "./engine";
import { type ToneChoice, toneChoices, toneId } from "./tone-choices";
import { usePlayerState } from "./use-player";

/** The part being played on the live guitar. Outlives the page: a visit to the processor ends in the same place. */
type Session = {
  song: string;
  part: string;
  /** Switched on by the song page, which then switches it off as well. */
  started: boolean;
};

let session: Session | null = null;
const listeners = new Set<() => void>();
const onScreen = new Set<string>();

function setSession(next: Session | null) {
  session = next;
  for (const listener of listeners) {
    listener();
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readSession = () => session;
const noSession = () => null;

if (typeof window !== "undefined") {
  liveStore.subscribe(() => {
    if (session && liveStore.get().input === "off") {
      // Another input is chosen by switching off and right on again.
      queueMicrotask(() => {
        if (session && liveStore.get().input === "off") {
          setSession(null);
        }
      });
    }
  });
}

/** Another page than the processor, where the tone is being turned, ends the playing. */
function leave() {
  if (
    !session ||
    onScreen.has(session.song) ||
    /\/processor\/?$/.test(window.location.pathname)
  ) {
    return;
  }
  const { started } = session;
  setSession(null);
  if (started) {
    stopGuitar();
  }
}

const clampTempo = (tempo: number) =>
  Math.min(RIG_MAX_TEMPO, Math.max(RIG_MIN_TEMPO, tempo));

function followTempo(tempo: number | null) {
  if (tempo && toneNow(toneStore.get()).rig.tempo !== clampTempo(tempo)) {
    toneActions.tempo(clampTempo(tempo));
  }
}

function takeTone(choice: ToneChoice, tempo: number | null) {
  if ("preset" in choice) {
    toneActions.takePreset(choice.preset, tempo && clampTempo(tempo));
    return;
  }
  const { id, name, rig } = choice;
  toneActions.take({
    rig: tempo ? { ...rig, tempo: clampTempo(tempo) } : rig,
    name,
    presetId: null,
    ownId: id,
  });
}

export type PlayAlong = {
  /** The part played by the listener now. */
  own: string | null;
  /** There is something to show: the guitar is on, on its way or failed to start. */
  shown: boolean;
  tone: { id: string | null; name: string };
  choices: readonly ToneChoice[];
  take: (choice: ToneChoice) => void;
  /** Call right in a tap. */
  start: (part: string) => void;
  stop: () => void;
  /** What the processor needs to open with this song. */
  processor: Pick<SongTones, "id" | "part">;
};

/** «Играть самому»: the live guitar with a tone for the song, in place of a part of the band. */
export function usePlayAlong({
  player,
  arrangement,
  enabled,
  part,
  remembered,
  onRemember,
  ownTones,
}: {
  player: SongPlayer;
  arrangement: ArrangementView;
  /** Not in the editor. */
  enabled: boolean;
  /** The part on the screen. */
  part: string;
  remembered: Readonly<Record<string, string>>;
  onRemember: (part: string, tone: string) => void;
  ownTones: readonly OwnTone[];
}): PlayAlong {
  const { id, tempo } = arrangement;
  const state = useLiveState();
  const tone = useTone();
  const name = useToneName(tone);
  const speed = usePlayerState(player, (now) => now.speed);
  const now = useSyncExternalStore(subscribe, readSession, noSession);
  const mine = enabled && now?.song === id ? now : null;
  const live = isLive(state);
  const own = mine && live ? mine.part : null;
  const heardTempo = tempo && tempo * speed;

  useEffect(() => player.setOwn(own), [player, own]);

  // The clean guitar is the same node all along, so an unplugged one comes back by itself.
  const { input } = state;
  useEffect(() => {
    if (enabled && input !== "starting") {
      player.setGuitar(live ? cleanGuitar() : null);
    }
  }, [player, enabled, input, live]);

  // Echoes keep to the beat of a slowed song.
  useEffect(() => {
    if (own) {
      followTempo(heardTempo);
    }
  }, [own, heardTempo]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    onScreen.add(id);
    return () => {
      onScreen.delete(id);
      // The next page has its address by then; a page mounted anew is back in the list.
      setTimeout(leave, 0);
    };
  }, [enabled, id]);

  const tonesOf = useCallback(
    (of: string) => {
      const tones = songTones(arrangement, of === CHORDS_TRACK ? "rhythm" : of);
      return {
        tones,
        choices: toneChoices(
          tones.suggestions,
          ownTones,
          remembered[of] ?? null,
        ),
      };
    },
    [arrangement, ownTones, remembered],
  );
  const shownPart = mine?.part ?? part;
  const { tones, choices } = useMemo(
    () => tonesOf(shownPart),
    [tonesOf, shownPart],
  );

  // Also a tone chosen on the processor's page while this part was being played.
  const current = toneId(tone);
  const best = tones.suggestions[0]?.preset.id;
  const before = own && remembered[own];
  useEffect(() => {
    if (own && current && current !== (before ?? best)) {
      onRemember(own, current);
    }
  }, [own, current, before, best, onRemember]);

  return {
    own,
    shown:
      enabled &&
      (live || (mine !== null && (input === "starting" || input === "error"))),
    tone: { id: current, name },
    choices,
    take: (choice) => takeTone(choice, heardTempo),
    start(of) {
      wakeTone();
      wakeLiveRig();
      const next = tonesOf(of);
      const wanted =
        next.choices.find((choice) => choice.id === remembered[of]) ??
        next.choices[0];
      // Knobs turned on the remembered tone stay as they were left.
      if (remembered[of] && wanted?.id === toneId(toneNow(toneStore.get()))) {
        followTempo(heardTempo);
      } else if (wanted) {
        takeTone(wanted, heardTempo);
      }
      keepSongTone(next.tones);
      const { muted } = liveStore.get();
      const started = !isLive(liveStore.get()) || (session?.started ?? false);
      void startGuitar();
      setSession({ song: id, part: of, started });
      if (muted === "you") {
        setMuted(false);
      }
    },
    stop() {
      followTempo(tempo);
      stopGuitar();
    },
    processor: { id: tones.id, part: tones.part },
  };
}
