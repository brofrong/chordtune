"use client";

import { useMemo } from "react";

import type { SongPlayer } from "@/features/player/engine";

import type { LabSong, Voice } from "./lab-song";
import { barPatterns } from "./patterns";
import { clamp, firstAfter, type Frame, type Paint } from "./stage";
import { StageCanvas } from "./stage-canvas";

const MAX_VOICES = 6;

/** One thing sounding: `level` is its height in the thread, 0 at the bottom, 1 on top. */
type Mark = { start: number; end: number; level: number; text: string | null };

type Thread = {
  id: string;
  name: string;
  /** Index of its colour. */
  hue: number;
  marks: Mark[];
  longest: number;
  /** Lines of a tab; 0 where there are no strings. */
  strings: number;
  /** Which bars are the same; only for the part to learn. */
  patterns: (number | null)[] | null;
  /** How much goes on in every bar, 0–1. */
  busy: number[];
};

const DRUM_LEVELS: Record<number, number> = {
  35: 0.08,
  36: 0.08,
  43: 0.3,
  45: 0.36,
  47: 0.42,
  48: 0.46,
  50: 0.5,
  37: 0.62,
  38: 0.62,
  39: 0.62,
  40: 0.62,
};

function threadOf(
  voice: Voice,
  hue: number,
  bars: number,
  mine: boolean,
): Thread {
  const { part, notation, beats } = voice;
  const strings = notation === "frets" ? part.strings.length : 0;
  let low = 127;
  let high = 0;
  for (const { beat } of beats) {
    for (const { pitch } of beat.notes) {
      low = Math.min(low, pitch ?? 127);
      high = Math.max(high, pitch ?? 0);
    }
  }
  const marks = beats.flatMap(({ beat, start, length }): Mark[] =>
    beat.notes.map((note) => ({
      start,
      end: start + length,
      level: strings
        ? 1 - (note.string - 0.5) / strings
        : notation === "drums"
          ? (DRUM_LEVELS[note.pitch ?? 0] ?? 0.9)
          : 0.1 + (0.8 * ((note.pitch ?? low) - low)) / Math.max(6, high - low),
      text:
        strings && !note.tie
          ? String(note.fret === "x" ? "×" : note.fret)
          : null,
    })),
  );
  return {
    id: part.id,
    name: part.name,
    hue,
    marks,
    longest: marks.reduce(
      (most, { start, end }) => Math.max(most, end - start),
      1,
    ),
    strings,
    patterns: mine ? barPatterns(beats, bars) : null,
    busy: busyBars(marks, bars),
  };
}

function busyBars(marks: readonly Mark[], bars: number): number[] {
  const counts = Array.from({ length: bars }, () => 0);
  for (const { start } of marks) {
    const bar = Math.floor(start + 1e-6);
    if (bar < bars) {
      counts[bar] = (counts[bar] ?? 0) + 1;
    }
  }
  const most = Math.max(1, ...counts);
  return counts.map((count) =>
    count ? 0.25 + 0.75 * Math.sqrt(count / most) : 0,
  );
}

/** A song without parts is its chords: every chord is a pattern of its own. */
function chordThread(song: LabSong): Thread {
  const names = [...new Set(song.chords.map(({ chord }) => chord))];
  const patterns = Array.from({ length: song.bars }, (_, bar) => {
    const span = song.chords.findLast(({ start }) => start <= bar + 1e-6);
    return span ? names.indexOf(span.chord) : null;
  });
  const marks = song.notes.map(({ start, end, string, fret }) => ({
    start,
    end,
    level: 1 - (string - 0.5) / song.strings,
    text: String(fret),
  }));
  return {
    id: "chords",
    name: "",
    hue: 0,
    marks,
    longest: marks.reduce(
      (most, { start, end }) => Math.max(most, end - start),
      1,
    ),
    strings: song.strings,
    patterns,
    busy: patterns.map((pattern) => (pattern === null ? 0 : 1)),
  };
}

type Layout = {
  pad: number;
  /** The whole song above. */
  top: number;
  rows: { y: number; height: number }[];
  mapEnd: number;
  /** The bars around the present place below. */
  lens: { y: number; height: number; rows: { y: number; height: number }[] };
};

function layoutOf(
  width: number,
  height: number,
  threads: readonly Thread[],
): Layout {
  const low = height < 420;
  const pad = width < 700 ? 14 : 28;
  const top = low ? 22 : 34;
  const share = (count: number, total: number, y: number, first: number) => {
    const weights = Array.from({ length: count }, (_, i) =>
      i === 0 ? first : 1,
    );
    const all = weights.reduce((sum, weight) => sum + weight, 0);
    let at = y;
    return weights.map((weight) => {
      const row = { y: at, height: (total * weight) / all };
      at += row.height;
      return row;
    });
  };
  const map = Math.min(height * 0.36, threads.length * 44 + 24);
  const mapEnd = top + map;
  const lensTop = mapEnd + (low ? 24 : 48);
  const lensHeight = height - lensTop - 10;
  return {
    pad,
    top,
    rows: share(threads.length, map, top, 1.6),
    mapEnd,
    lens: {
      y: lensTop,
      height: lensHeight, // A phone on its side has room for one instrument in detail: yours.
      rows: share(low ? 1 : threads.length, lensHeight, lensTop, 2),
    },
  };
}

/**
 * The whole song on top, every instrument a thread, and under it the bars being played with
 * their notes. Nothing to zoom: the shape and the detail are both there.
 */
export function ScoreView({
  song,
  player,
  label,
}: {
  song: LabSong;
  player: SongPlayer;
  label: string;
}) {
  const threads = useMemo(() => threadsOf(song), [song]);
  const paint = useMemo(() => scorePaint(song, threads), [song, threads]);
  return (
    <StageCanvas
      player={player}
      paint={paint}
      label={label}
      scrub={(dx, _dy, box) => -dx / ((box.width * 0.78) / lensBars(box.width))}
      onTap={(x, y, box) => {
        const { pad, mapEnd, lens } = layoutOf(box.width, box.height, threads);
        if (y < mapEnd + 12) {
          const bar = ((x - pad) / (box.width - pad * 2)) * song.bars;
          player.seek(clamp(Math.floor(bar), 0, song.bars - 1));
          return;
        }
        // A tap on an instrument leaves it alone on the stage, another brings the band back.
        const row = lens.rows.findIndex((r) => y >= r.y && y < r.y + r.height);
        const thread = threads[row];
        if (thread && thread.id !== "chords") {
          const solo = player.getState().tracks[thread.id]?.solo ?? false;
          for (const { id } of threads) {
            player.setTrack(id, { solo: id === thread.id && !solo });
          }
          player.seek(player.position());
        }
      }}
    />
  );
}

function threadsOf(song: LabSong): Thread[] {
  const mine =
    song.part ??
    song.voices.find(({ part }) => part.instrument === "guitar")?.part ??
    song.voices[0]?.part;
  const sorted = [...song.voices]
    .filter(({ beats }) => beats.some(({ beat }) => beat.notes.length > 0))
    .sort((a, b) => Number(b.part === mine) - Number(a.part === mine))
    .slice(0, MAX_VOICES);
  return sorted.length > 0
    ? sorted.map((voice, hue) =>
        threadOf(voice, hue, song.bars, voice.part === mine),
      )
    : [chordThread(song)];
}

const lensBars = (width: number) => (width < 700 ? 2 : width < 1000 ? 3 : 4);

function scorePaint(song: LabSong, threads: readonly Thread[]): Paint {
  return (frame) => {
    const layout = layoutOf(frame.width, frame.height, threads);
    paintSections(frame, song, layout);
    threads.forEach((thread, index) => {
      paintThread(frame, song, thread, layout, index);
    });
    paintLens(frame, song, threads, layout);
  };
}

function paintSections(
  { c, ink, width, bar }: Frame,
  song: LabSong,
  { pad, top, mapEnd }: Layout,
) {
  const scale = (width - pad * 2) / song.bars;
  c.textBaseline = "middle";
  c.textAlign = "left";
  let free = 0;
  for (const { label, start, end } of song.sections) {
    const x = pad + start * scale;
    const now = bar >= start && bar < end;
    if (now) {
      c.fillStyle = ink.accent;
      c.globalAlpha = 0.14;
      c.beginPath();
      c.roundRect(x, top - 4, (end - start) * scale, mapEnd - top + 8, 8);
      c.fill();
      c.globalAlpha = 1;
    }
    c.font = `${now ? 650 : 500} 12px ${ink.font}`;
    const text = label ?? "";
    const wide = c.measureText(text).width;
    if (now || (x > free && wide < (end - start) * scale)) {
      if (now && x < free) {
        c.clearRect(x - 4, 0, wide + 12, top - 5);
      }
      c.fillStyle = now ? ink.chord : ink.muted;
      const at = Math.min(x, width - pad - wide);
      c.fillText(text, at, top - 15);
      free = at + wide + 8;
    }
  }
}

function paintThread(
  { c, ink, width, bar }: Frame,
  song: LabSong,
  thread: Thread,
  { pad, rows }: Layout,
  index: number,
) {
  const row = rows[index];
  if (!row) {
    return;
  }
  const scale = (width - pad * 2) / song.bars;
  const height = row.height - 5;
  const middle = row.y + row.height / 2;
  const own = ink.hues[thread.hue % ink.hues.length] ?? ink.text;
  c.fillStyle = ink.text;
  c.globalAlpha = 0.16;
  c.fillRect(pad, middle - 0.5, width - pad * 2, 1);
  if (thread.patterns) {
    // What is being played now, wherever it comes again.
    const { patterns } = thread;
    const now = patterns[clamp(Math.floor(bar + 1e-6), 0, song.bars - 1)];
    patterns.forEach((pattern, at) => {
      if (pattern === null) {
        return;
      }
      const same = pattern === now;
      c.fillStyle = own;
      c.globalAlpha = same ? 1 : 0.32;
      c.beginPath();
      c.roundRect(
        pad + at * scale + 0.75,
        middle - height / 2,
        Math.max(1, scale - 1.5),
        height,
        Math.min(6, scale / 3),
      );
      c.fill();
    });
  } else {
    c.fillStyle = own;
    c.globalAlpha = 0.5;
    thread.busy.forEach((busy, bar) => {
      if (busy > 0) {
        const tall = Math.max(3, height * busy);
        c.fillRect(pad + bar * scale, middle - tall / 2, scale + 0.3, tall);
      }
    });
  }
  c.globalAlpha = 1;
}

function paintLens(
  frame: Frame,
  song: LabSong,
  threads: readonly Thread[],
  { pad, top, mapEnd, lens }: Layout,
) {
  const { c, ink, width, height, bar, still } = frame;
  const bars = lensBars(width);
  const scale = (width * 0.78) / bars;
  const line = width * 0.22;
  const origin = still ? Math.floor(bar / bars + 1e-6) * bars : bar;
  const x = (at: number) => line + (at - origin) * scale;
  const from = origin - line / scale;
  const to = origin + (width - line) / scale;
  const mapScale = (width - pad * 2) / song.bars;
  const px = pad + bar * mapScale;

  // What of the map is under the glass.
  const a = pad + clamp(from, 0, song.bars) * mapScale;
  const b = pad + clamp(to, 0, song.bars) * mapScale;
  c.fillStyle = ink.text;
  c.globalAlpha = 0.09;
  c.beginPath();
  c.moveTo(a, mapEnd + 3);
  c.lineTo(b, mapEnd + 3);
  c.lineTo(width, lens.y - 4);
  c.lineTo(0, lens.y - 4);
  c.closePath();
  c.fill();
  c.globalAlpha = 1;
  c.fillRect(px - 1.25, top - 5, 2.5, mapEnd - top + 10);

  for (let at = Math.ceil(from); at <= to && at <= song.bars; at++) {
    c.globalAlpha = 0.18;
    c.fillRect(x(at) - 0.5, lens.y, 1, lens.height);
  }
  c.globalAlpha = 1;
  c.font = `600 ${height < 420 ? 14 : 18}px ${ink.font}`;
  c.textAlign = "left";
  c.textBaseline = "middle";
  for (const { chord, start, end } of song.chords) {
    if (end > from && start < to) {
      const now = bar >= start && bar < end;
      c.fillStyle = now ? ink.chord : ink.text;
      c.globalAlpha = now ? 1 : 0.6;
      c.fillText(
        chord,
        Math.max(x(start), now ? 8 : -99) + 4,
        lens.y - (height < 420 ? 11 : 20),
      );
    }
  }
  c.globalAlpha = 1;

  threads.forEach((thread, index) => {
    const row = lens.rows[index];
    if (row) {
      paintNotes(frame, thread, row, x, from, to);
    }
  });
  c.fillStyle = ink.chord;
  c.beginPath();
  c.roundRect(x(bar) - 1.5, lens.y - 2, 3, lens.height + 4, 2);
  c.fill();
}

function paintNotes(
  { c, ink, bar, width }: Frame,
  thread: Thread,
  row: { y: number; height: number },
  x: (bar: number) => number,
  from: number,
  to: number,
) {
  const { strings, marks, longest } = thread;
  const own = ink.hues[thread.hue % ink.hues.length] ?? ink.text;
  const pad = Math.min(10, row.height * 0.12);
  const room = row.height - pad * 2;
  const y = (level: number) => row.y + pad + (1 - level) * room;
  if (strings) {
    c.fillStyle = ink.string;
    c.globalAlpha = 0.35;
    for (let string = 0; string < strings; string++) {
      c.fillRect(0, y((string + 0.5) / strings) - 0.5, width, 1);
    }
  }
  const thick = strings
    ? Math.min(room / strings - 1, 22)
    : clamp(room * 0.13, 4, 9);
  const size = Math.min(15, thick * 0.92);
  const numbers = strings > 0 && size >= 7.5;
  c.font = `650 ${size}px ${ink.font}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  let i = firstAfter(marks, from - longest);
  for (; i < marks.length; i++) {
    const mark = marks[i];
    if (!mark || mark.start > to) {
      break;
    }
    if (mark.end < from) {
      continue;
    }
    const a = x(mark.start);
    const b = Math.max(a + thick, x(mark.end) - 3);
    const now = bar >= mark.start && bar < mark.end;
    const at = y(mark.level);
    c.fillStyle = own;
    c.globalAlpha = now ? 1 : mark.end <= bar ? 0.3 : 0.6;
    c.beginPath();
    c.roundRect(a, at - thick / 2, b - a, thick, thick / 2);
    c.fill();
    if (numbers && mark.text) {
      c.globalAlpha = 1;
      c.fillStyle = ink.background;
      c.fillText(mark.text, a + thick * 0.6, at + 0.5);
    }
  }
  c.globalAlpha = 1;
  if (thread.name && row.height > 26) {
    c.font = `600 12px ${ink.font}`;
    c.textAlign = "left";
    const wide = c.measureText(thread.name).width;
    c.fillStyle = ink.background;
    c.globalAlpha = 0.8;
    c.beginPath();
    c.roundRect(8, row.y + 3, wide + 12, 18, 9);
    c.fill();
    c.globalAlpha = 1;
    c.fillStyle = own;
    c.fillText(thread.name, 14, row.y + 12.5);
  }
}
