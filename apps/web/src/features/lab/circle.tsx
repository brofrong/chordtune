"use client";

import type { Shape } from "@chordtune/chord-sheet";
import { useMemo } from "react";

import type { SongPlayer } from "@/features/player/engine";

import { fingerAt, FINGERS, type FretWindow } from "./fingers";
import type { LabSong } from "./lab-song";
import { type Lap, lapAt } from "./laps";
import {
  type Neck,
  paintFinger,
  paintFretNumbers,
  paintGoal,
  paintNeck,
  paintOpen,
} from "./neck";
import { paintPhrase } from "./phrase";
import { clamp, ease, fitFont, type Frame, mix, type Paint } from "./stage";
import { StageCanvas } from "./stage-canvas";

const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;
/** Seconds before a change: the goal shows, then the hand goes. */
const GOAL_SEC = 1.3;
const LEAVE_SEC = 0.42;

type Ring = { x: number; y: number; outer: number; inner: number };

/** The same geometry for painting and for tapping. */
function ringOf(
  width: number,
  height: number,
): { ring: Ring; beside: boolean } {
  const beside = width > height * 1.15;
  const room = beside
    ? Math.min(height - 16, width * 0.56)
    : Math.min(width - 20, height - 150);
  const outer = room / 2;
  return {
    beside,
    ring: {
      x: beside ? Math.max(outer + 20, width * 0.31) : width / 2,
      y: beside ? height / 2 : outer + Math.max(34, (height - room - 110) / 2),
      outer,
      // A small ring needs more of itself for the names.
      inner: outer * (outer < 150 ? 0.72 : 0.77),
    },
  };
}

/** Where in the lap the song is: the round from 0 and bars into it. */
function placeIn({ start, length, rounds }: Lap, bar: number) {
  const round = clamp(Math.floor((bar - start) / length + 1e-6), 0, rounds - 1);
  return { round, at: clamp(bar - start - round * length, 0, length) };
}

/**
 * A section goes round as it does in the head: its chords keep their places on a circle, and the
 * hand in the middle moves to the next one before it comes.
 */
export function CircleView({
  song,
  player,
  label,
}: {
  song: LabSong;
  player: SongPlayer;
  label: string;
}) {
  const paint = useMemo(() => circlePaint(song), [song]);
  return (
    <StageCanvas
      player={player}
      paint={paint}
      label={label}
      onTap={(x, y, box) => {
        const { ring } = ringOf(box.width, box.height);
        const away = Math.hypot(x - ring.x, y - ring.y);
        const lap = song.laps[lapAt(song.laps, player.position())];
        if (!lap || away < ring.inner * 0.9 || away > ring.outer * 1.08) {
          player.toggle();
          return;
        }
        const turn =
          ((Math.atan2(y - ring.y, x - ring.x) - TOP + TAU) % TAU) / TAU;
        const at = turn * lap.length;
        const chord = lap.chords.find(({ end }) => end > at);
        const { round } = placeIn(lap, player.position());
        player.seek(lap.start + round * lap.length + (chord?.start ?? 0));
      }}
    />
  );
}

function circlePaint(song: LabSong): Paint {
  return (frame) => {
    const { c, width, height, bar, still } = frame;
    const index = lapAt(song.laps, bar);
    const lap = song.laps[index];
    if (!lap) {
      return;
    }
    const { ring, beside } = ringOf(width, height);
    const place = placeIn(lap, bar);
    // A new circle opens up, so it is seen that the part has changed.
    const open = still ? 1 : ease((bar - lap.start) / 0.15 + 0.35);
    c.save();
    c.translate(ring.x, ring.y);
    c.scale(mix(0.9, 1, open), mix(0.9, 1, open));
    c.translate(-ring.x, -ring.y);
    paintRing(frame, song, lap, ring, place);
    c.restore();
    paintHand(frame, song, lap, ring);
    paintHead(frame, lap, song.laps[index + 1] ?? null, ring, place, beside);
    if (beside) {
      const x = ring.x + ring.outer + 44;
      paintPhrase(frame, song, {
        x,
        y: height / 2 + 4,
        width: width - x - 28,
        size: height < 420 ? 22 : 34,
        lines: 3,
      });
    } else {
      paintPhrase(frame, song, {
        x: 16,
        y: ring.y + ring.outer + 44,
        width: width - 32,
        size: 24,
        center: true,
      });
    }
  };
}

function paintRing(
  frame: Frame,
  song: LabSong,
  lap: Lap,
  { x, y, outer, inner }: Ring,
  { round, at }: { round: number; at: number },
) {
  const { c, ink } = frame;
  const angle = (bars: number) => TOP + (bars / lap.length) * TAU;
  const middle = (outer + inner) / 2;
  const thick = outer - inner;
  const gap = lap.chords.length > 1 ? 3 / middle : 0;
  const arc = (from: number, to: number, a: number, b: number) => {
    c.beginPath();
    c.arc(x, y, b, from, to);
    c.arc(x, y, a, to, from, true);
    c.closePath();
  };

  for (const { chord, start, end } of lap.chords) {
    const from = angle(start) + gap / 2;
    const to = angle(end) - gap / 2;
    const now = at >= start - 1e-6 && at < end - 1e-6;
    arc(from, to, inner, outer);
    c.fillStyle = ink.surface2;
    c.fill();
    if (now) {
      c.fillStyle = ink.accent;
      c.globalAlpha = 0.35;
      c.fill();
      c.globalAlpha = 1;
      arc(from, clamp(angle(at), from + 0.001, to), inner, outer);
      c.fill();
    }
    const half = (from + to) / 2;
    // At the sides a name lies across the ring, at the top along it.
    const room = Math.min(
      (to - from) * middle * 0.86,
      (thick * 0.9) / Math.max(0.5, Math.abs(Math.cos(half))),
    );
    fitFont(frame, chord, thick * 0.5, room, 650);
    c.textAlign = "center";
    c.textBaseline = "middle";
    const passed = now && at > (start + end) / 2;
    c.fillStyle = now ? (passed ? ink.onAccent : ink.text) : ink.text;
    c.fillText(
      chord === "N.C." ? "–" : chord,
      x + Math.cos(half) * middle,
      y + Math.sin(half) * middle + 1,
    );
  }

  // Strokes of the strumming hand are notches on the inner edge.
  const first = lap.start + round * lap.length;
  for (const { at: moment, down, muted, accent } of song.strokes) {
    const inside = moment - first;
    if (inside < -1e-6 || inside >= lap.length - 1e-6) {
      continue;
    }
    const a = angle(inside);
    const age = at - inside;
    const hit = age >= 0 && age < 0.09;
    const r = inner - thick * 0.2;
    c.beginPath();
    c.arc(
      x + Math.cos(a) * r,
      y + Math.sin(a) * r,
      (down ? 4.2 : 2.6) * (accent ? 1.25 : 1) * (hit ? 1.7 : 1),
      0,
      TAU,
    );
    c.fillStyle = hit ? ink.chord : ink.text;
    c.globalAlpha = hit ? 1 : muted ? 0.25 : 0.5;
    c.fill();
  }
  c.globalAlpha = 1;

  const now = angle(at);
  c.strokeStyle = ink.text;
  c.lineWidth = 3.5;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(x + Math.cos(now) * (inner - 5), y + Math.sin(now) * (inner - 5));
  c.lineTo(x + Math.cos(now) * (outer + 5), y + Math.sin(now) * (outer + 5));
  c.stroke();
}

/** The frets that hold these shapes, from the nut while they are near it. */
export function neckFor(shapes: readonly (Shape | null)[]): FretWindow {
  const pressed = shapes
    .flatMap((shape) => shape ?? [])
    .filter((fret): fret is number => fret !== null && fret > 0);
  const highest = Math.max(4, ...pressed);
  const lowest = Math.min(highest, ...pressed);
  return highest <= 6
    ? { from: 1, frets: highest }
    : { from: lowest, frets: Math.max(4, highest - lowest + 1) };
}

/** One piece of the neck for the whole round, so that only fingers move; null if it is too long. */
function viewOf(song: LabSong, lap: Lap): FretWindow | null {
  const view = neckFor(lap.chords.map(({ chord }) => song.shapeOf(chord)));
  return view.frets <= 7 ? view : null;
}

/** The chord in the middle; fingers go to the next one before it sounds. */
function paintHand(
  frame: Frame,
  song: LabSong,
  lap: Lap,
  { x, y, inner }: Ring,
) {
  const { bar, still } = frame;
  const span = song.chords.findLast(({ start }) => start <= bar + 1e-6);
  const next = song.chords.find(({ start }) => start > bar + 1e-6) ?? null;
  const shape = song.shapeOf(span?.chord ?? "");
  const coming = next && song.shapeOf(next.chord);
  const near = next ? next.start - bar : Infinity;
  const shown =
    coming && near < LEAVE_SEC * song.second * 0.5 && !still ? coming : shape;
  if (!shown) {
    return;
  }
  const strings = shown.length;
  const view = viewOf(song, lap) ?? neckFor([shown]);
  const height = inner * 1.18;
  const width = Math.min(inner * 1.04, strings * 54);
  const neck: Neck = {
    x: x - width / 2,
    y: y - height / 2 + inner * 0.06,
    width,
    height,
    lying: false,
    strings,
    view,
  };
  paintNeck(frame, neck, shown);
  paintOpen(frame, neck, shown);
  paintFretNumbers(frame, neck, 12);
  for (const finger of FINGERS) {
    const contacts = song.chordHand[finger];
    const spot = fingerAt(contacts, bar, LEAVE_SEC * song.second, still);
    const goal = contacts.find(({ start }) => start > bar + 1e-6);
    if (
      goal &&
      goal.start - bar < GOAL_SEC * song.second &&
      !(
        spot &&
        spot.string === goal.string &&
        spot.until === goal.until &&
        spot.fret === goal.fret
      )
    ) {
      paintGoal(frame, neck, goal);
    }
    // A finger with nothing to do would look like a part of the chord.
    if (spot && (spot.down > 0 || spot.to)) {
      paintFinger(frame, neck, { ...spot, finger });
    }
  }
}

/** The name of the section, how many rounds are left, and what comes after them. */
function paintHead(
  frame: Frame,
  lap: Lap,
  next: Lap | null,
  ring: Ring,
  { round }: { round: number },
  beside: boolean,
) {
  const { c, ink, width, height } = frame;
  const size = height < 420 ? 15 : beside ? 20 : 16;
  const x = beside ? ring.x + ring.outer + 44 : 18;
  let y = beside ? height * 0.24 : 18;
  c.font = `600 ${size}px ${ink.font}`;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = ink.text;
  const label = lap.label ?? "";
  c.fillText(label, x, y);
  if (lap.rounds > 1) {
    const from = beside ? x + 5 : x + c.measureText(label).width + 16;
    if (beside) {
      y += size * 1.3;
    }
    for (let i = 0; i < lap.rounds; i++) {
      c.beginPath();
      c.arc(from + i * 14, y, 4, 0, TAU);
      c.globalAlpha = i <= round ? 1 : 0.25;
      c.fillStyle = i <= round ? ink.chord : ink.text;
      c.fill();
    }
    c.globalAlpha = 1;
  }
  if (next && round === lap.rounds - 1) {
    c.fillStyle = ink.muted;
    const chords = next.chords
      .slice(0, 4)
      .map(({ chord }) => chord)
      .join(" ");
    if (beside) {
      c.fillText(`→ ${next.label ?? ""} ${chords}`, x, height * 0.86);
    } else {
      c.textAlign = "right";
      c.fillText(`→ ${chords}`, width - 18, 18);
    }
  }
}
