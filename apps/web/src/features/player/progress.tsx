"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";
import { fromBars, type Scale, type Sheet } from "./sheet";
import { usePlayerState } from "./use-player";

export function clockText(sec: number): string {
  const whole = Math.max(0, Math.floor(sec));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The song from end to end, cut into its sections; drag or tap to go anywhere. */
export function Progress({
  player,
  sheet,
  time,
  className,
}: {
  player: SongPlayer;
  sheet: Sheet;
  /** Seconds of the song against its bars. */
  time: Scale;
  className?: string;
}) {
  const t = useTranslations("player");
  const bar = usePlayerState(player, (state) => state.bar);
  const loop = usePlayerState(player, (state) => state.loop);
  const speed = usePlayerState(player, (state) => state.speed);
  const [hint, setHint] = useState<number | null>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const fills = useRef(new Map<number, HTMLSpanElement>());
  const clock = useRef<HTMLSpanElement>(null);

  const parts = sheet.blocks.flatMap(({ section, label, span }) =>
    span ? [{ section, label, ...span }] : [],
  );
  const total = Math.max(1, sheet.bars);
  const nameAt = (at: number) => {
    const index = parts.findLastIndex(({ start }) => start <= at + 1e-6);
    return parts[index]?.label ?? t("sectionNumber", { number: index + 1 });
  };
  const barNumber = (at: number) => {
    const part = parts.findLast(({ start }) => start <= at + 1e-6);
    return part
      ? {
          bar: Math.floor(at - part.start + 1e-6) + 1,
          total: Math.max(1, Math.round(part.end - part.start)),
        }
      : { bar: 1, total: 1 };
  };

  useEffect(
    () =>
      player.onFrame((at) => {
        if (knob.current) {
          knob.current.style.left = `${(at / total) * 100}%`;
        }
        for (const part of sheet.blocks) {
          const fill = fills.current.get(part.section);
          if (fill && part.span) {
            const { start, end } = part.span;
            const share = Math.min(
              1,
              Math.max(0, (at - start) / (end - start)),
            );
            fill.style.transform = `scaleX(${share})`;
          }
        }
        if (clock.current) {
          const text = clockText(fromBars(time, at) / speed);
          if (clock.current.textContent !== text) {
            clock.current.textContent = text;
          }
        }
      }),
    [player, sheet, time, total, speed],
  );

  const seconds = time.values.at(-1) ?? 0;
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="group relative h-9 min-w-0 flex-1">
        <div
          aria-hidden
          className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2"
        >
          {parts.map(({ section, start, end }) => (
            <span
              key={section}
              className={cn(
                "absolute inset-y-0 overflow-hidden rounded-full bg-foreground/15",
                loop && start >= loop.from && end <= loop.to && "bg-chord/40",
              )}
              style={{
                left: `${(start / total) * 100}%`,
                width: `calc(${((end - start) / total) * 100}% - 3px)`,
              }}
            >
              <span
                ref={(element) => {
                  if (element) {
                    fills.current.set(section, element);
                  } else {
                    fills.current.delete(section);
                  }
                }}
                className="absolute inset-0 origin-left rounded-full bg-chord"
                style={{ transform: "scaleX(0)" }}
              />
            </span>
          ))}
          <span
            ref={knob}
            className="absolute top-1/2 left-0 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-chord transition-[scale] group-hover:scale-125 group-has-focus-visible:ring-3 group-has-focus-visible:ring-ring"
          />
        </div>
        {hint !== null && (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-full z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-foreground px-2.5 py-1 font-medium text-background text-xs"
            style={{
              left: `clamp(2.5rem, ${(hint / total) * 100}%, calc(100% - 2.5rem))`,
            }}
          >
            {nameAt(hint)}
          </span>
        )}
        <input
          type="range"
          aria-label={t("position")}
          aria-valuetext={t("positionValue", {
            name: nameAt(bar),
            ...barNumber(bar),
          })}
          min={0}
          max={Math.max(1, Math.ceil(total) - 1)}
          step={1}
          value={bar}
          onChange={(event) => {
            const at = Number(event.currentTarget.value);
            setHint(at);
            player.seek(at);
          }}
          onPointerMove={(event) => {
            if (event.pointerType === "mouse") {
              const box = event.currentTarget.getBoundingClientRect();
              setHint(
                Math.min(
                  total - 0.01,
                  Math.max(0, ((event.clientX - box.left) / box.width) * total),
                ),
              );
            }
          }}
          onPointerLeave={() => setHint(null)}
          onPointerUp={() => setHint(null)}
          onBlur={() => setHint(null)}
          className="absolute inset-0 m-0 size-full cursor-pointer touch-pan-y opacity-0"
        />
      </div>
      <span className="hidden shrink-0 text-muted-foreground text-xs tabular-nums lg:block">
        <span ref={clock}>0:00</span> / {clockText(seconds / speed)}
      </span>
    </div>
  );
}
