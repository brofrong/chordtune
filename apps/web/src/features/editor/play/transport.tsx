"use client";

import { Headphones, Loader, Pause, Play, Repeat } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { SongPlayer } from "@/features/player/engine";
import { usePlayerState } from "@/features/player/use-player";
import { VideoBox } from "@/features/player/video-box";
import { useSpeedFormat } from "@/features/song/speed-chips";

import { ToolButton } from "../tool-button";

const SPEEDS = [1, 0.75, 0.5];

/** Where the cursor is, in bars; `to` is there when something is selected. */
export type PlayPlace = { from: number; to: number | null };

/** Listening while editing: from the cursor, around it, slower, one part, and the original. */
export function Transport({
  player,
  place,
  count,
  track,
  trackName,
  original,
  onBeforePlay,
  onStop,
}: {
  player: SongPlayer;
  place: PlayPlace;
  count: number;
  /** The track that can be heard alone. */
  track: string | null;
  trackName: string;
  /** What the original recording plays from, if there is one. */
  original: "stems" | "video" | null;
  /** Gives the player the edits it has not got yet. */
  onBeforePlay: () => void;
  /** Paused by hand in this bar: what was heard wrong is there. */
  onStop: (bar: number) => void;
}) {
  const t = useTranslations("editor.play");
  const formatSpeed = useSpeedFormat();
  const playing = usePlayerState(player, (state) => state.playing);
  const loading = usePlayerState(player, (state) => state.loading);
  const bar = usePlayerState(player, (state) => state.bar);
  const speed = usePlayerState(player, (state) => state.speed);
  const source = usePlayerState(player, (state) => state.source);
  const [looping, setLooping] = useState(false);
  const [solo, setSolo] = useState(false);

  const { from, to } = place;
  const loopFrom = Math.floor(from);
  const loopTo = Math.max(loopFrom + 1, Math.ceil(to ?? from));
  useEffect(() => {
    player.setLoop(looping ? { from: loopFrom, to: loopTo } : null);
    const at = player.position();
    if (
      looping &&
      player.getState().playing &&
      (at < loopFrom || at >= loopTo)
    ) {
      player.seek(loopFrom);
    }
  }, [player, looping, loopFrom, loopTo]);

  useEffect(() => {
    if (!track || !solo) {
      return;
    }
    player.setTrack(track, { solo: true });
    return () => player.setTrack(track, { solo: false });
  }, [player, track, solo]);

  const began = useRef<PlayPlace | null>(null);
  const toggle = () => {
    const now = player.getState();
    if (now.playing || now.loading) {
      const at = player.position();
      player.pause();
      // A cursor put somewhere while the song played is where the hand works already.
      const { current } = began;
      if (now.playing && !looping && current?.from === from && to === null) {
        onStop(Math.min(count - 1, Math.floor(at)));
      }
    } else {
      began.current = place;
      onBeforePlay();
      void player.play(from);
    }
  };
  const latest = useRef(toggle);
  useEffect(() => {
    latest.current = toggle;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.key !== " " ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        target?.closest(
          "input, textarea, select, [contenteditable=true], [data-slot=sheet-content], [data-slot=popover-content], [data-slot=select-content]",
        )
      ) {
        return;
      }
      event.preventDefault();
      // A button pressed by hand keeps the focus: Space is for the song.
      if (target instanceof HTMLElement && target.closest("button")) {
        target.blur();
      }
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // The video needs its box on the screen before it can start.
  const resume = useRef<number | null>(null);
  const choose = (next: "band" | "stems" | "video") => {
    if (next === source) {
      return;
    }
    const state = player.getState();
    resume.current = state.playing || state.loading ? player.position() : null;
    onBeforePlay();
    player.setSource(next);
  };
  useEffect(() => {
    if (resume.current !== null) {
      const at = resume.current;
      resume.current = null;
      void player.play(at);
    }
  }, [player, source]);

  const shown = playing ? bar : Math.floor(from);
  return (
    <div className="flex items-center gap-1 bg-surface px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:px-8 md:pt-2">
      <button
        type="button"
        disabled={count === 0}
        aria-label={playing || loading ? t("pause") : t("play")}
        title={`${playing || loading ? t("pause") : t("play")} · ${t("space")}`}
        onClick={toggle}
        className="mr-1 flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-[background-color,scale] hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring active:scale-95 disabled:opacity-40 md:size-11"
      >
        {loading ? (
          <Loader className="size-5 animate-spin" />
        ) : playing ? (
          <Pause className="size-5 fill-current" strokeWidth={0} />
        ) : (
          <Play className="ml-0.5 size-5 fill-current" />
        )}
      </button>
      <span className="min-w-15 whitespace-nowrap text-muted-foreground text-sm tabular-nums">
        {count > 0 && t("bar", { bar: Math.min(shown, count - 1) + 1 })}
      </span>
      <ToolButton
        label={t(to === null ? "loopBar" : "loopSelection")}
        active={looping}
        onClick={() => setLooping(!looping)}
      >
        <Repeat />
      </ToolButton>
      <ToolButton
        label={t("speed")}
        active={speed !== 1}
        className="w-12 tabular-nums"
        onClick={() =>
          player.setSpeed(
            SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1,
          )
        }
      >
        {formatSpeed(speed)}
      </ToolButton>
      {track && source !== "video" && (
        <ToolButton
          label={t("solo", { name: trackName })}
          active={solo}
          onClick={() => setSolo(!solo)}
        >
          <Headphones />
        </ToolButton>
      )}
      {original && (
        <button
          type="button"
          aria-pressed={source === original}
          title={t("originalHint")}
          onClick={() => choose(source === original ? "band" : original)}
          className="ml-auto h-11 rounded-full bg-surface-2 px-4 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground md:h-9"
        >
          {t("original")}
        </button>
      )}
    </div>
  );
}

/**
 * The original in its own place under the header, where it covers neither the bars nor the tools:
 * on a computer the bars leave it a column (`--video-side`), on a phone they start under it.
 */
export function OriginalVideo({ player }: { player: SongPlayer }) {
  const shown = usePlayerState(player, (state) => state.source === "video");
  return (
    shown && (
      <>
        <div className="h-52 shrink-0 md:hidden" />
        {/* The box is made for the bottom of the song page: the frame puts its bottom here. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[calc(6.75rem+12.5rem+7.75rem)] [transform:translateZ(0)] md:h-[calc(6.75rem+12.5rem+6rem)] *:pointer-events-auto">
          <VideoBox player={player} />
        </div>
      </>
    )
  );
}
