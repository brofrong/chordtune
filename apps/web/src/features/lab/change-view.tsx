"use client";

import { Mic } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { useToast } from "@/components/toast";
import type { SongPlayer } from "@/features/player/engine";
import { usePlayerState } from "@/features/player/use-player";
import { cn } from "@/lib/utils";

import { type HardChange, hardChanges, type Move } from "./changes";
import { neckFor } from "./circle";
import { FINGER_FILL } from "./finger-fill";
import {
  chordTouches,
  type Contact,
  fingerAt,
  FINGERS,
  handOf,
} from "./fingers";
import type { LabSong } from "./lab-song";
import {
  type Neck,
  onNeck,
  paintFinger,
  paintFretNumbers,
  paintGoal,
  paintNeck,
  paintOpen,
} from "./neck";
import type { Paint } from "./stage";
import { StageCanvas } from "./stage-canvas";
import { type Ear, useChangeEar } from "./use-change-ear";

const SLOWEST = 0.5;
const STEP = 0.05;
/** The fingers leave this long before the second chord, so the way is seen. */
const LEAVE_SEC = 0.7;

/** Two chords and nothing else: the place where the song stumbles, slowed down until it does not. */
export function ChangeView({
  song,
  player,
  label,
}: {
  song: LabSong;
  player: SongPlayer;
  label: string;
}) {
  const t = useTranslations("lab");
  const toast = useToast();
  const changes = useMemo(() => hardChanges(song.chords, song.shapeOf), [song]);
  const [chosen, setChosen] = useState(0);
  const change = changes[chosen] ?? changes[0] ?? null;
  const speed = usePlayerState(player, (state) => state.speed);
  const playing = usePlayerState(player, (state) => state.playing);
  const { ear, start, stop } = useChangeEar(
    song,
    change?.from ?? "",
    change?.to ?? "",
  );

  // The song shrinks to the bars around the change; every round is a little faster.
  useEffect(() => {
    if (!change) {
      return;
    }
    const { loop } = change;
    player.setLoop(loop);
    player.setSpeed(SLOWEST);
    player.seek(loop.from);
    let last = loop.from;
    const leave = player.onFrame((bar) => {
      if (bar < last - 0.5 && player.getState().playing) {
        const next = player.getState().speed + STEP;
        player.setSpeed(Math.min(1, Math.round(next * 100) / 100));
      }
      last = bar;
    });
    return () => {
      leave();
      player.setLoop(null);
      player.setSpeed(1);
    };
  }, [player, change]);

  // The band and the microphone do not go together: it would hear the band.
  useEffect(() => {
    if (playing) {
      stop();
    }
  }, [playing, stop]);

  const paint = useMemo(
    () => (change ? changePaint(song, change) : () => {}),
    [song, change],
  );
  if (!change) {
    return (
      <p className="p-6 text-center text-muted-foreground">{t("noChanges")}</p>
    );
  }
  const listen = () => {
    if (ear.on) {
      stop();
      return;
    }
    player.pause();
    void start().catch((error: unknown) => {
      const code =
        error instanceof Error && "code" in error ? String(error.code) : "";
      toast(
        t(code === "permission-denied" ? "micDenied" : "micFailed"),
        "error",
      );
    });
  };
  /** Seconds the song gives for one chord. */
  const asked = (change.loop.to - change.at) / song.second;

  return (
    <div className="absolute inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 px-4 pt-2 md:grid-cols-[minmax(0,1fr)_minmax(17rem,24rem)] md:grid-rows-[auto_minmax(0,1fr)] md:gap-x-10 md:px-8 low:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)] low:grid-rows-[auto_minmax(0,1fr)] low:gap-1">
      <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] md:col-span-2 low:col-span-2">
        {changes.map((item, index) => (
          <button
            key={`${item.from} ${item.to}`}
            type="button"
            aria-pressed={item === change}
            onClick={() => setChosen(index)}
            className={cn(
              "h-10 shrink-0 rounded-full px-4 font-semibold text-muted-foreground text-base outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring low:h-9",
              item === change && "bg-surface-2 text-foreground",
            )}
          >
            {item.from} → {item.to}
          </button>
        ))}
      </div>
      <div className="relative min-h-0">
        <StageCanvas player={player} paint={paint} label={label} />
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-4 low:gap-2">
        {ear.on ? (
          <Timing ear={ear} change={change} asked={asked} />
        ) : (
          <>
            <ul className="grid gap-x-4 gap-y-2.5 max-md:grid-cols-2 low:grid-cols-1 low:gap-y-1.5">
              {change.moves.map((move) => (
                <Step key={move.finger} move={move} />
              ))}
            </ul>
          </>
        )}
        <div className="flex items-center gap-4">
          {!ear.on && (
            <p className="whitespace-nowrap font-semibold text-xl tabular-nums tracking-tight md:text-2xl">
              {t("tempo", { percent: Math.round(speed * 100) })}
            </p>
          )}
          <button
            type="button"
            aria-pressed={ear.on}
            onClick={listen}
            className={cn(
              "flex h-11 w-fit items-center gap-2 rounded-full bg-surface-2 px-4 font-medium text-sm outline-none transition-colors hover:text-chord focus-visible:ring-3 focus-visible:ring-ring low:h-9",
              ear.on && "bg-primary/20 text-chord",
            )}
          >
            <Mic className="size-4.5" />
            {t(ear.on ? "stopListening" : "listen")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Step({ move }: { move: Move }) {
  const t = useTranslations("lab");
  const { finger, kind, to } = move;
  const barre = to !== null && to.string !== to.until;
  return (
    <li className="flex items-center gap-2.5 text-base leading-tight md:text-lg low:text-sm">
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full font-bold text-background text-sm",
          FINGER_FILL[finger],
          kind === "lift" && "opacity-45",
        )}
      >
        {finger}
      </span>
      <span className={cn(kind === "stay" && "font-semibold")}>
        {barre && kind !== "stay"
          ? t("moves.barre", { fret: to.fret })
          : t(`moves.${kind}`, {
              string: to?.string ?? 0,
              fret: to?.fret ?? 0,
            })}
      </span>
    </li>
  );
}

/** Every change as a bar; under the line the song will not have to wait. */
function Timing({
  ear,
  change,
  asked,
}: {
  ear: Ear;
  change: HardChange;
  asked: number;
}) {
  const t = useTranslations("lab");
  const most = asked * 2;
  const inTime = ear.gaps.slice(-4);
  const ready = inTime.length === 4 && inTime.every((gap) => gap <= asked);
  const last = ear.gaps.at(-1);
  return (
    <div aria-live="polite" className="flex flex-col gap-3 low:gap-1">
      <p className="font-semibold text-5xl tracking-tight low:text-3xl">
        {ear.waits === 0 ? change.from : change.to}
        <span className="ml-3 font-normal text-base text-muted-foreground tracking-normal">
          {last ? t("seconds", { sec: last.toFixed(1) }) : t("playIt")}
        </span>
      </p>
      <div className="relative flex h-24 items-end gap-1.5 low:h-14">
        {ear.gaps.map((gap, index) => (
          <span
            // Index as key: the list only grows at the end
            key={index}
            className={cn(
              "w-4 rounded-full",
              gap <= asked ? "bg-tune-in" : "bg-muted-foreground/50",
            )}
            style={{ height: `${Math.min(1, gap / most) * 100}%` }}
          />
        ))}
        <span className="absolute inset-x-0 bottom-1/2 border-chord border-t-2 border-dashed" />
      </div>
      <p className="text-muted-foreground text-sm">
        {ready ? t("ready") : t("asked", { sec: asked.toFixed(1) })}
      </p>
    </div>
  );
}

function changePaint(song: LabSong, change: HardChange): Paint {
  const { loop, at } = change;
  const a = song.shapeOf(change.from) ?? [];
  const b = song.shapeOf(change.to) ?? [];
  const contacts: Contact[] = [
    ...chordTouches(a).map((touch) => ({
      ...touch,
      start: loop.from,
      end: at,
    })),
    ...chordTouches(b).map((touch) => ({ ...touch, start: at, end: loop.to })),
  ];
  const hand = handOf(contacts);
  const view = neckFor([a, b]);
  return (frame) => {
    const { c, ink, width, height, bar, still } = frame;
    const lying = width > height;
    const strings = b.length;
    const place = Math.min(loop.to - 1e-3, Math.max(loop.from, bar));
    const after = place >= at - 1e-6;
    const low = height < 300;
    const across = Math.min(
      strings * 72,
      lying ? height - (low ? 26 : 60) : width - 60,
    );
    const neck: Neck = lying
      ? {
          x: 34,
          y: (height - across) / 2 - 8,
          width: Math.min(width - 40, 900),
          height: across,
          lying,
          strings,
          view,
        }
      : {
          x: (width - across) / 2 + 8,
          y: 30,
          width: across,
          height: Math.min(height - 40, across * 1.35),
          lying,
          strings,
          view,
        };
    const shape = after ? b : a;
    paintNeck(frame, neck, shape);
    paintOpen(frame, neck, shape);
    paintFretNumbers(frame, neck, 12);
    for (const finger of FINGERS) {
      const own = hand[finger];
      const spot = fingerAt(own, place, LEAVE_SEC * song.second, still);
      const goal = own.find(({ start }) => start === at);
      const from = own.find(
        ({ start, end }) => start === loop.from && end === at,
      );
      if (goal && !after && from !== goal) {
        if (from) {
          // The way of the finger, from one string to the other.
          const p = onNeck(neck, (from.string + from.until) / 2, from.fret);
          const q = onNeck(neck, (goal.string + goal.until) / 2, goal.fret);
          c.strokeStyle = ink.finger[finger];
          c.lineWidth = 3;
          c.globalAlpha = 0.45;
          c.beginPath();
          c.moveTo(p.x, p.y);
          c.lineTo(q.x, q.y);
          c.stroke();
          c.globalAlpha = 1;
        }
        paintGoal(frame, neck, goal);
      }
      if (
        spot &&
        (after ? goal : from || place > at - LEAVE_SEC * song.second)
      ) {
        paintFinger(frame, neck, { ...spot, finger });
      }
    }
  };
}
