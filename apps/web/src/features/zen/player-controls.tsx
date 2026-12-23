"use client";

import {
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { formatSpeed, SPEEDS } from "@/features/song/speed-chips";
import { cn } from "@/lib/utils";

import { type Score, scoreAt, type ScorePosition } from "./breakdown";

/** Gap between the section segments, in pixels. */
const GAP = 4;
/** More sections than this and their names do not fit side by side on a phone. */
const NAMED_SECTIONS = 5;

/** One tap slows down, as in the breakdown's design: 1× → 0.75× → 0.5× → 1.5× → 1.25× → 1×. */
export function nextSpeed(speed: number): number {
  const index = SPEEDS.findIndex((value) => value === speed);
  return SPEEDS[(index - 1 + SPEEDS.length) % SPEEDS.length] ?? 1;
}

export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const ROUND =
  "relative flex size-11 shrink-0 items-center justify-center rounded-full text-foreground/80 outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-chord disabled:opacity-35 [&_svg]:size-5";
const ON = "bg-chord/10 text-chord";

export function PlayerControls({
  score,
  position,
  time,
  partName,
  playing,
  ready,
  speed,
  onSpeedChange,
  repeat,
  onRepeatChange,
  muted,
  onMutedChange,
  onToggle,
  onSeek,
}: {
  score: Score;
  position: ScorePosition;
  time: number;
  partName: (section: number) => string;
  /** Playing or counting in. */
  playing: boolean;
  /** Not started yet, or back at the beginning: the button says «Начать». */
  ready: boolean;
  speed: number;
  onSpeedChange: (speed: number) => void;
  repeat: boolean;
  onRepeatChange: (repeat: boolean) => void;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
  onToggle: () => void;
  onSeek: (time: number) => void;
}) {
  const t = useTranslations("zen");
  const { bar, number, previousBar, nextBar } = position;
  const { part } = bar;
  const { parts, total } = score;
  const share = total ? Math.min(1, time / total) : 0;
  const partIndex = parts.indexOf(part);
  const place = { bar: number, total: part.count };
  const name = partName(part.section);

  return (
    <footer className="shrink-0 px-(--pad) pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] short:pt-1 low:flex low:items-center low:gap-5 low:pb-[calc(0.25rem+env(safe-area-inset-bottom))]">
      <div className="low:min-w-0 low:flex-1">
        <div
          role="group"
          aria-label={t("sections")}
          className="flex"
          style={{ gap: GAP }}
        >
          {parts.map((item) => {
            const here = item === part;
            const done = here
              ? (time - item.start) / (item.end - item.start)
              : time >= item.end
                ? 1
                : 0;
            const label = partName(item.section);
            return (
              <button
                key={item.first}
                type="button"
                title={label}
                aria-label={label}
                aria-current={here || undefined}
                onClick={() => onSeek(item.start)}
                style={{ flexGrow: item.end - item.start }}
                className={cn(
                  "flex h-9 min-w-0 basis-0 flex-col justify-end gap-2 rounded text-left text-muted-foreground text-xs outline-none focus-visible:ring-2 focus-visible:ring-chord low:h-6 low:gap-1",
                  here && "font-semibold text-foreground",
                )}
              >
                <span
                  className={cn(
                    "truncate",
                    parts.length > NAMED_SECTIONS && "@max-[500px]:hidden",
                  )}
                >
                  {label}
                </span>
                <span className="block h-[5px] shrink-0 overflow-hidden rounded-full bg-surface-2">
                  <span
                    className="block h-full rounded-full bg-chord"
                    style={{
                      width: `${Math.min(1, Math.max(0, done)) * 100}%`,
                    }}
                  />
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative -mt-[15px] h-6 has-focus-visible:rounded has-focus-visible:ring-2 has-focus-visible:ring-chord">
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 size-3 -translate-1/2 rounded-full bg-chord"
            style={{
              left: `calc(${share * 100}% + ${GAP * (partIndex - share * (parts.length - 1))}px)`,
            }}
          />
          <input
            type="range"
            min={0}
            max={total}
            step={0.01}
            value={time}
            aria-label={t("position")}
            aria-valuetext={t("positionValue", { part: name, ...place })}
            className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
            onChange={(event) => {
              // From the nearest note back, so the sound starts with an attack.
              const at = Math.min(Number(event.target.value), total - 0.01);
              onSeek(scoreAt(score, at, false).current.start);
            }}
          />
        </div>
        <div className="flex justify-between gap-3 text-muted-foreground text-xs tabular-nums">
          <span>{clock(time / speed)}</span>
          <span className="min-w-0 truncate">
            {name} · {t("bar", place)}
            {repeat && ` · ${t("repeating")}`}
          </span>
          <span>{clock(total / speed)}</span>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center pt-1 low:pt-0">
        <div className="flex items-center">
          <button
            type="button"
            aria-label={t("speed", { speed: formatSpeed(speed) })}
            onClick={() => onSpeedChange(nextSpeed(speed))}
            className={cn(
              ROUND,
              "w-auto min-w-11 rounded-xl px-1 font-semibold text-sm tabular-nums",
              speed !== 1 && ON,
            )}
          >
            {formatSpeed(speed)}
          </button>
          <button
            type="button"
            aria-label={t("repeat")}
            aria-pressed={repeat}
            onClick={() => onRepeatChange(!repeat)}
            className={cn(ROUND, repeat && ON)}
          >
            <Repeat />
          </button>
        </div>
        <div className="flex items-center gap-2 @max-[355px]:gap-0.5">
          <button
            type="button"
            aria-label={t("prevBar")}
            className={cn(ROUND, "[&_svg]:fill-current")}
            onClick={() => onSeek((previousBar ?? bar).start)}
          >
            <SkipBack />
          </button>
          <button
            type="button"
            aria-label={t(playing ? "pause" : ready ? "start" : "resume")}
            onClick={onToggle}
            className="flex size-[60px] items-center justify-center rounded-full bg-primary text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-foreground @max-[500px]:size-14 low:size-11 [&_svg]:size-6 [&_svg]:fill-current"
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <button
            type="button"
            aria-label={t("nextBarButton")}
            disabled={!nextBar}
            className={cn(ROUND, "[&_svg]:fill-current")}
            onClick={() => nextBar && onSeek(nextBar.start)}
          >
            <SkipForward />
          </button>
        </div>
        <button
          type="button"
          aria-label={muted ? t("unmute") : t("mute")}
          onClick={() => onMutedChange(!muted)}
          className={cn(ROUND, "justify-self-end", muted && ON)}
        >
          {muted ? <VolumeX /> : <Volume2 />}
        </button>
      </div>
    </footer>
  );
}
