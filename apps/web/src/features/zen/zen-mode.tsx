"use client";

import type { Rhythm, SongDoc, ZenModeId } from "@chordtune/chord-sheet";
import { RotateCcw, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ActiveBeat, SongSound } from "@/features/rhythm/playback";
import { spring } from "@/lib/motion";

import {
  displayFor,
  locate,
  type PlayerView,
  positionAt,
  prepareScore,
  writtenTime,
} from "./breakdown";
import { BreakdownView } from "./breakdown-view";
import { ChordsView } from "./chords-view";
import { PlayerControls } from "./player-controls";
import { SoloView } from "./solo-view";
import { TextView } from "./text-view";
import { useWakeLock } from "./use-wake-lock";
import { unlockSound, useZenClock } from "./use-zen-clock";
import { ViewSwitch } from "./view-switch";
import { ZenPanel } from "./zen-panel";
import { zenLines } from "./zen-timing";
import { ownsSpaceKey, seekTime } from "./zen-view";

const COUNT_FROM = 3;
const COUNT_MS = 700;

type Phase = "ready" | "count" | "play" | "pause" | "done";

/** Arrow keys inside these already move something of their own. */
const ARROW_OWNERS =
  '[data-slot="toggle-group"], [data-slot="popover-content"]';

/**
 * Full-screen play-along. After a 3-2-1 count the song runs in tempo, with the guitar sounding,
 * in one of three views: the breakdown (strings, frets and count of the bar, where the song has
 * them), the chords with the nearest lines, or the whole text. Switching views, speed or sound
 * keeps the place in the song.
 */
export function ZenMode({
  doc,
  rhythms,
  bpm,
  speed,
  onSpeedChange,
  initialView,
  mode,
  onModeChange,
  sound,
  capoControl,
  title,
  artist,
  songKey,
  played,
  onFinished,
  onClose,
}: {
  /** Has at least one event in its timeline. */
  doc: SongDoc;
  rhythms: Rhythm[];
  /** The song tempo; section and block tempos come from the document. */
  bpm: number;
  /** Playback speed: time is song time, so changing it keeps the place in the song. */
  speed: number;
  onSpeedChange: (speed: number) => void;
  /** The view to open on; by default the breakdown where there is one, else the whole text. */
  initialView?: PlayerView;
  /** In the whole text: chords above the words, or the section's chord strip. */
  mode: ZenModeId;
  onModeChange: (mode: ZenModeId) => void;
  sound: SongSound;
  /** The listener's capo picker, shown in the header. */
  capoControl?: React.ReactNode;
  title: string;
  artist: string;
  songKey?: string | null;
  /** The viewer's play count, shown on the finish card. */
  played: number;
  onFinished: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("zen");
  const tSong = useTranslations("song");
  const [phase, setPhase] = useState<Phase>("ready");
  const [count, setCount] = useState(COUNT_FROM);
  const [muted, setMuted] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const finished = useRef(false);

  const score = useMemo(
    () => prepareScore(doc, rhythms, bpm, sound),
    [doc, rhythms, bpm, sound],
  );
  const lines = useMemo(() => zenLines(doc, rhythms, bpm), [doc, rhythms, bpm]);
  // Songs without notes to break down open on the text, as they always have.
  const [view, setView] = useState<PlayerView>(
    initialView ?? (score.available ? "breakdown" : "text"),
  );
  const { time, seek, now } = useZenClock(score, {
    playing: phase === "play",
    speed,
    muted,
    repeat,
  });
  // The clock ticks every frame, the position only on a step: the views are memo'd on it.
  const { cell, count: beat } = locate(score, time);
  const position = useMemo(
    () => positionAt(score, { cell, count: beat }, repeat),
    [score, cell, beat, repeat],
  );
  const { current, bar, number } = position;
  const display = displayFor(view, current);
  const paused = phase === "ready" || phase === "pause";

  useWakeLock(phase !== "done");

  // Countdown, then play.
  useEffect(() => {
    if (phase !== "count") {
      return;
    }
    if (count === 0) {
      setPhase("play");
      return;
    }
    const timer = setTimeout(() => setCount((n) => n - 1), COUNT_MS);
    return () => clearTimeout(timer);
  }, [phase, count]);

  const over = phase === "play" && !repeat && time >= score.total - 1e-6;
  useEffect(() => {
    if (over && !finished.current) {
      finished.current = true;
      setPhase("done");
      onFinished();
    }
  }, [over, onFinished]);

  // Leaving the app pauses the song instead of letting it run on unseen.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        setPhase((current) =>
          current === "play" || current === "count" ? "pause" : current,
        );
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const startFrom = (at: number) => {
    if (!muted) {
      unlockSound();
    }
    finished.current = false;
    seek(at);
    setCount(COUNT_FROM);
    setPhase("count");
  };

  const togglePause = () => {
    if (phase === "play" || phase === "count") {
      setPhase("pause");
    } else if (paused) {
      // From the attack of the note on screen, not from the middle of its ring.
      startFrom(current.start);
    }
  };

  const fromStart = () => {
    seek(0);
    setPhase("ready");
  };

  const partName = useCallback(
    (section: number) =>
      doc.sections[section]?.label ?? t("part", { number: section + 1 }),
    [doc, t],
  );
  // A line that takes no time starts at the next one that does.
  const seekLine = useCallback(
    (section: number, line: number, item: number | null) => {
      const at = seekTime(lines, section, line, item);
      if (at !== null) {
        seek(at);
      }
    },
    [lines, seek],
  );
  const seekBeat = useCallback(
    (section: number, line: number, place: ActiveBeat) => {
      const at = writtenTime(score, { section, line, ...place }, now());
      if (at !== null) {
        seek(at);
      }
    },
    [score, seek, now],
  );

  // Zen takes focus when it opens, so Space starts the song instead of pressing the dock's play
  // button behind it again; that button (or whatever had focus) gets it back on close.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    root.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  const onKey = (event: KeyboardEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    if (event.key === "Escape") {
      // An open popover (the capo list) closes first; zen only on the next Escape.
      if (
        !event.defaultPrevented &&
        !document.querySelector('[data-slot="popover-content"][data-open]')
      ) {
        onClose();
      }
    } else if (event.key === " ") {
      // Space on a focused button, chip or row in zen presses that control, not start/pause.
      const zen = root.current;
      if (event.defaultPrevented || (zen && ownsSpaceKey(target, zen))) {
        return;
      }
      event.preventDefault();
      togglePause();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const { previousBar, nextBar } = position;
      const modified = event.altKey || event.ctrlKey || event.metaKey;
      if (
        phase === "done" ||
        modified ||
        event.defaultPrevented ||
        target?.closest(ARROW_OWNERS)
      ) {
        return;
      }
      event.preventDefault();
      const to = event.key === "ArrowLeft" ? (previousBar ?? bar) : nextBar;
      if (to) {
        seek(to.start);
      }
    }
  };
  // The listener is added once and reaches the latest handler through a ref.
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyRef.current(event);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", listener);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", listener);
    };
  }, []);

  const sectionName = partName(bar.part.section);
  const tempo = t("tempo", { bpm: Math.round(bar.tempo * speed) });
  const meter = current.tab || current.rhythm?.key ? bar.meter : null;

  return (
    <motion.div
      ref={root}
      role="dialog"
      aria-modal
      aria-label={title}
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="dark zen-player fixed inset-0 z-[60] flex flex-col bg-background text-foreground outline-none"
    >
      <div
        inert={phase === "done"}
        className="@container flex min-h-0 w-full flex-1 flex-col overflow-hidden"
      >
        <div className="relative shrink-0 wide:mb-4 low:mb-2 low:flex low:items-center low:gap-4 low:px-(--pad) low:pt-[calc(0.5rem+env(safe-area-inset-top))]">
          <header className="relative isolate flex min-h-32 items-center gap-3 px-(--pad) pt-[env(safe-area-inset-top)] pb-3 @max-[500px]:min-h-24 short:min-h-16 short:pb-1.5 wide:min-h-24 wide:pt-3 wide:pr-[29rem] low:min-h-0 low:min-w-0 low:flex-1 low:p-0">
            <div
              aria-hidden
              // Lighten: the black forest and the night sky take the scheme's own dark colour.
              className="absolute inset-0 -z-10 bg-[url(/zen/dusk.svg)] bg-background bg-center bg-cover bg-no-repeat before:absolute before:inset-0 before:bg-[color-mix(in_oklab,var(--foreground)_10%,var(--background))] before:mix-blend-lighten after:absolute after:inset-0 after:bg-[linear-gradient(0deg,var(--background),transparent_40%),linear-gradient(90deg,color-mix(in_oklab,var(--background)_80%,transparent),transparent_80%)] @max-[500px]:bg-[length:500px_auto] @max-[500px]:bg-[position:left_bottom] low:hidden"
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("close")}
              className="size-11 shrink-0 rounded-full border-foreground/20 bg-background/65 backdrop-blur-lg hover:bg-background/85 dark:hover:bg-background/85"
              onClick={onClose}
            >
              <X />
            </Button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-semibold text-[clamp(1.375rem,4.7cqw,2.125rem)] leading-[1.15] tracking-[-0.04em] short:text-xl">
                {title}
              </h1>
              <p className="mt-0.5 flex min-w-0 flex-wrap gap-x-2 text-foreground/85 text-sm @max-[500px]:text-xs">
                <span className="max-w-full truncate">
                  {[artist, songKey, meter].filter(Boolean).join(" · ")}
                </span>
                {capoControl && (
                  <span className="[&>button]:relative [&>button]:before:absolute [&>button]:before:-inset-x-2 [&>button]:before:-inset-y-3">
                    {capoControl}
                  </span>
                )}
              </p>
            </div>
          </header>
          <ViewSwitch
            view={view}
            breakdown={score.available || view === "breakdown"}
            onChange={setView}
          />
        </div>

        {display === "text" ? (
          <>
            <TextView
              doc={doc}
              lines={lines}
              time={time}
              current={current}
              mode={mode}
              sound={sound}
              paused={paused}
              onLine={seekLine}
              onBeat={seekBeat}
              onPause={togglePause}
            />
            {paused && (
              <ZenPanel
                mode={mode}
                onModeChange={onModeChange}
                onFromStart={fromStart}
              />
            )}
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-(--pad)">
            {display === "breakdown" ? (
              <BreakdownView
                score={score}
                position={position}
                repeat={repeat}
                title={sectionName}
                barLabel={t("bar", { bar: number, total: bar.part.count })}
                pattern={`${current.rhythm?.name || t("tab")} · ${tempo}`}
                warning={
                  bar.lost > 0
                    ? tSong("unreachable", {
                        count: bar.lost,
                        fret: sound.capo ?? 0,
                      })
                    : null
                }
                partName={partName}
                onSeek={seek}
              />
            ) : display === "tab" ? (
              <SoloView
                cell={current}
                title={sectionName}
                tempo={tempo}
                onBeat={seekBeat}
              />
            ) : (
              <ChordsView
                doc={doc}
                position={position}
                repeat={repeat}
                tempo={tempo}
                partName={partName}
                onSeekLine={seekLine}
              />
            )}
          </div>
        )}

        <PlayerControls
          score={score}
          position={position}
          time={time}
          partName={partName}
          playing={phase === "play" || phase === "count"}
          ready={phase === "ready"}
          speed={speed}
          onSpeedChange={onSpeedChange}
          repeat={repeat}
          onRepeatChange={setRepeat}
          muted={muted}
          onMutedChange={setMuted}
          onToggle={togglePause}
          onSeek={seek}
        />
      </div>

      <AnimatePresence>
        {phase === "count" && count > 0 && (
          <motion.div
            key={count}
            aria-hidden
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center font-extrabold text-8xl text-chord"
            initial={{ opacity: 0, scale: 1.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ duration: 0.35 }}
          >
            {count}
          </motion.div>
        )}
        {phase === "done" && (
          <motion.div
            className="absolute inset-x-6 top-1/2 z-30 mx-auto flex max-w-sm -translate-y-1/2 flex-col items-center gap-3 rounded-3xl border border-border bg-popover/95 p-6 text-center shadow-xl backdrop-blur-xl"
            initial={{ opacity: 0, scale: 0.85, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={spring.pop}
          >
            <span className="font-extrabold text-5xl text-chord">
              {t("doneTitle")}
            </span>
            <span className="text-sm">{t("doneText", { count: played })}</span>
            <div className="mt-2 flex gap-2">
              <Button variant="outline" onClick={() => startFrom(0)}>
                <RotateCcw />
                {t("again")}
              </Button>
              <Button onClick={onClose}>{t("finish")}</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
