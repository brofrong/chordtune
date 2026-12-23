"use client";

import { useMemo } from "react";

import type { SongPlayer } from "@/features/player/engine";

import type { LabSong } from "./lab-song";
import { rowAt, wordRows } from "./phrase";
import { clamp, firstAfter, fitFont, type Frame, type Paint } from "./stage";
import { StageCanvas } from "./stage-canvas";
import type { Word } from "./words";

const TAU = Math.PI * 2;

/** A line of the song large enough for the other side of the room, and the strumming under it. */
export function WordsView({
  song,
  player,
  label,
}: {
  song: LabSong;
  player: SongPlayer;
  label: string;
}) {
  const paint = useMemo(() => wordsPaint(song), [song]);
  return (
    <StageCanvas
      player={player}
      paint={paint}
      label={label}
      scrub={(dx, _dy, box) => -dx / (box.width * 0.4)}
    />
  );
}

type Placed = { word: Word; x: number; line: number };

/** Breaks a line of the song so that its letters are as large as they can be. */
function place(
  { c, ink }: Frame,
  words: readonly Word[],
  width: number,
  height: number,
  most: number,
): { placed: Placed[]; size: number; lines: number } {
  for (let size = most; ; size -= 2) {
    c.font = `600 ${size}px ${ink.font}`;
    const space = size * 0.27;
    const placed: Placed[] = [];
    let x = 0;
    let line = 0;
    let fits = true;
    for (const word of words) {
      const wide = c.measureText(word.text).width;
      if (x > 0 && x + wide > width) {
        x = 0;
        line++;
      }
      fits &&= wide <= width;
      placed.push({ word, x, line });
      x += wide + space;
    }
    if ((fits && (line + 1) * size * 1.9 <= height) || size <= 18) {
      return { placed, size, lines: line + 1 };
    }
  }
}

function wordsPaint(song: LabSong): Paint {
  return (frame) => {
    const { width, height, bar } = frame;
    const low = height < 420;
    const pad = width < 700 ? 18 : 48;
    const foot = low ? 74 : 150;
    const row = rowAt(song, bar, 0.6);
    if (row === null) {
      paintChordsOnly(frame, song, pad, height - foot);
    } else {
      paintRow(frame, song, row, pad, height - foot);
    }
    paintPulse(frame, song, height - foot, low);
  };
}

function paintRow(
  frame: Frame,
  song: LabSong,
  row: number,
  pad: number,
  height: number,
) {
  const { c, ink, width, bar } = frame;
  const words = wordRows(song)[row] ?? [];
  const next = wordRows(song)[row + 1];
  const follows = next && (next[0]?.start ?? Infinity) - bar < 6;
  const room = height * (follows ? 0.74 : 0.95);
  const { placed, size, lines } = place(
    frame,
    words,
    width - pad * 2,
    room,
    Math.min(76, width * 0.12),
  );
  const step = size * 1.9;
  const top = Math.max(0, (room - lines * step) / 2) + size * 1.6;
  c.textAlign = "left";
  for (const { word, x, line } of placed) {
    const y = top + line * step;
    const left = pad + x;
    c.textBaseline = "alphabetic";
    c.font = `600 ${size}px ${ink.font}`;
    const share = clamp((bar - word.start) / (word.end - word.start), 0, 1);
    c.fillStyle = ink.text;
    c.globalAlpha = share >= 1 ? 0.45 : 1;
    c.fillText(word.text, left, y);
    c.globalAlpha = 1;
    if (share > 0 && share < 1) {
      c.save();
      c.beginPath();
      c.rect(
        left,
        y - size,
        c.measureText(word.text).width * share,
        size * 1.4,
      );
      c.clip();
      c.fillStyle = ink.chord;
      c.fillText(word.text, left, y);
      c.restore();
    }
    if (word.chord) {
      const at =
        left + c.measureText(word.text.slice(0, word.chord.letter)).width;
      const span = song.chords.findLast(
        ({ start }) => start <= word.start + 0.02,
      );
      const now = span && bar >= span.start && bar < span.end;
      chordName(
        frame,
        word.chord.name,
        at,
        y - size * 1.08,
        size * 0.52,
        Boolean(now),
      );
    }
  }
  if (follows && next) {
    fitFont(
      frame,
      next.map(({ text }) => text).join(" "),
      Math.min(size * 0.55, 30),
      width - pad * 2,
      500,
    );
    c.textBaseline = "middle";
    c.fillStyle = ink.text;
    c.globalAlpha = 0.5;
    c.fillText(next.map(({ text }) => text).join(" "), pad, height * 0.87);
    c.globalAlpha = 1;
  }
}

function chordName(
  { c, ink }: Frame,
  name: string,
  x: number,
  y: number,
  size: number,
  now: boolean,
) {
  c.font = `650 ${size}px ${ink.font}`;
  c.textBaseline = "middle";
  if (now) {
    c.fillStyle = ink.accent;
    c.beginPath();
    c.roundRect(
      x - size * 0.3,
      y - size * 0.66,
      c.measureText(name).width + size * 0.6,
      size * 1.3,
      size * 0.4,
    );
    c.fill();
  }
  c.fillStyle = now ? ink.onAccent : ink.chord;
  c.fillText(name, x, y);
}

/** Nobody sings: the coming chords take the place of the words. */
function paintChordsOnly(
  frame: Frame,
  song: LabSong,
  pad: number,
  height: number,
) {
  const { c, ink, width, bar } = frame;
  const first = Math.max(0, firstAfter(song.chords, bar) - 1);
  const size = Math.min(150, width * 0.2, height * 0.42);
  let x = pad;
  for (let i = first; i < song.chords.length; i++) {
    const span = song.chords[i];
    if (!span || x > width) {
      break;
    }
    const now = i === first && bar < span.end;
    const own = now ? size : size * 0.6;
    c.font = `650 ${own}px ${ink.font}`;
    c.textBaseline = "alphabetic";
    c.textAlign = "left";
    c.fillStyle = now ? ink.chord : ink.text;
    c.globalAlpha = now ? 1 : clamp(0.7 - (i - first) * 0.17, 0.12, 1);
    c.fillText(span.chord, x, height * 0.6);
    x += c.measureText(span.chord).width + size * 0.35;
  }
  c.globalAlpha = 1;
}

/** One bar of strumming; a ball jumps from stroke to stroke. */
function paintPulse(frame: Frame, song: LabSong, top: number, low: boolean) {
  const { c, ink, width, bar, still } = frame;
  const first = Math.floor(bar + 1e-6);
  const wide = Math.min(760, width - 48);
  const left = (width - wide) / 2 + wide / 16;
  const x = (at: number) => left + at * wide;
  const y = top + (low ? 46 : 88);
  const size = low ? 11 : 17;
  const strokes = song.strokes.filter(
    ({ at }) => at >= first - 1e-6 && at < first + 1,
  );
  const beats =
    strokes.length > 0
      ? strokes.map(({ at }) => at - first)
      : [0, 0.25, 0.5, 0.75];
  c.lineCap = "round";
  c.lineJoin = "round";
  beats.forEach((at, index) => {
    const stroke = strokes[index];
    const age = bar - first - at;
    const hit = age >= 0 && age < 0.09;
    const cx = x(at);
    c.strokeStyle = hit ? ink.chord : ink.text;
    c.fillStyle = hit ? ink.chord : ink.text;
    c.globalAlpha = hit ? 1 : age > 0 ? 0.3 : stroke?.muted ? 0.4 : 0.8;
    if (!stroke) {
      c.beginPath();
      c.arc(cx, y, at === 0 ? 7 : 5, 0, TAU);
      c.fill();
      return;
    }
    const tip = (stroke.down ? 1 : -1) * size;
    c.lineWidth = stroke.accent ? 6 : 3.75;
    c.beginPath();
    c.moveTo(cx, y - tip);
    c.lineTo(cx, y + tip);
    c.moveTo(cx - size * 0.6, y + tip * 0.35);
    c.lineTo(cx, y + tip);
    c.lineTo(cx + size * 0.6, y + tip * 0.35);
    c.stroke();
  });
  c.globalAlpha = 1;
  const at = bar - first;
  const from = beats.findLast((beat) => beat <= at + 1e-6) ?? 0;
  const to = beats.find((beat) => beat > at + 1e-6) ?? 1;
  const share = clamp((at - from) / Math.max(1e-6, to - from), 0, 1);
  const hop = still
    ? 0
    : Math.sin(share * Math.PI) *
      (low ? 14 : 30) *
      Math.min(1, (to - from) * 5);
  const ball = still ? x(from) : x(at);
  c.beginPath();
  c.arc(ball, y - size - (low ? 8 : 13) - hop, low ? 5 : 8, 0, TAU);
  c.fillStyle = ink.accent;
  c.fill();
}
