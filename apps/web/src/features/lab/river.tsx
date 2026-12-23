"use client";

import { useMemo } from "react";

import type { SongPlayer } from "@/features/player/engine";

import type { LabSong, StringNote } from "./lab-song";
import { noteColour } from "./neck";
import { paintPhrase } from "./phrase";
import { clamp, firstAfter, type Frame, type Paint } from "./stage";
import { StageCanvas } from "./stage-canvas";

const TAU = Math.PI * 2;
/** Bars a struck note takes to calm down. */
const SPLASH = 0.14;
/** A held note leaves the line over its last moments. */
const FADE = 0.03;

type River = {
  frame: Frame;
  song: LabSong;
  /** Notes run from right to left over lying strings, or from top to bottom on a tall screen. */
  lying: boolean;
  /** Pixels a bar, and the bar the line stands at. */
  scale: number;
  origin: number;
  line: number;
  gap: number;
  /** First string's edge. */
  edge: number;
  r: number;
};

const flow = ({ lying, line, scale, origin }: River, bar: number) =>
  lying ? line + (bar - origin) * scale : line - (bar - origin) * scale;

const lane = ({ lying, edge, gap, song }: River, string: number) =>
  edge + (lying ? string - 0.5 : song.strings - string + 0.5) * gap;

/** The shortest usual step of the song, so that numbers never run into each other. */
function usualStep(song: LabSong): number {
  const starts = [
    ...new Set(song.notes.map(({ start }) => Math.round(start * 96))),
  ].sort((a, b) => a - b);
  const steps = starts
    .slice(1)
    .map((start, i) => (start - (starts[i] ?? 0)) / 96)
    .sort((a, b) => a - b);
  return clamp(steps[Math.floor(steps.length * 0.12)] ?? 1, 1 / 16, 1);
}

/** Notes come to a line that stays put: the eye rests, and time is distance. */
export function RiverView({
  song,
  player,
  label,
}: {
  song: LabSong;
  player: SongPlayer;
  label: string;
}) {
  const paint = useMemo(() => riverPaint(song), [song]);
  return (
    <StageCanvas
      player={player}
      paint={paint}
      label={label}
      scrub={(dx, dy, box) =>
        box.width > box.height
          ? -dx / (box.width * 0.4)
          : dy / (box.height * 0.4)
      }
    />
  );
}

function riverPaint(song: LabSong): Paint {
  const step = usualStep(song);
  const longest = song.notes.reduce(
    (most, { start, end }) => Math.max(most, end - start),
    1,
  );
  return (frame) => {
    const { width, height, bar, still } = frame;
    const lying = width > height;
    const low = height < 420;
    const head = low ? 34 : 52;
    const foot = lying ? (song.words.length ? (low ? 74 : 104) : 40) : 118;
    const gap = lying
      ? Math.min(84, (height - head - foot) / song.strings)
      : Math.min(
          62,
          (width - (song.strokes.length && !song.part ? 84 : 40)) /
            song.strings,
        );
    const r = Math.min(gap * 0.44, 28);
    const long = lying ? width : height;
    const line = lying ? clamp(width * 0.13, 56, 150) : height - foot - r - 10;
    const ahead = lying ? width - line : line - head;
    const scale = clamp(
      (r * 2 + 6) / (song.part ? step : 0.125),
      ahead / (lying ? 3.4 : 2.2),
      ahead / 0.8,
    );
    // Less motion: the picture stands for a page of bars and only the line moves.
    const page = Math.max(1, Math.floor((ahead - r) / scale));
    const origin = still ? Math.floor(bar / page + 1e-6) * page : bar;
    const river: River = {
      frame,
      song,
      lying,
      scale,
      origin,
      line,
      gap,
      edge: lying
        ? head + (height - head - foot - gap * song.strings) / 2
        : song.strokes.length && !song.part
          ? 16
          : (width - gap * song.strings) / 2,
      r,
    };
    const from = still ? origin : bar;
    const to = from + ahead / scale + 0.2;

    const { c } = frame;
    c.save();
    if (!lying) {
      // The names of the chords have the top to themselves.
      c.beginPath();
      c.rect(0, head, width, height);
      c.clip();
    }
    paintBars(river, from, to, long);
    paintStrings(river);
    paintLine(river);
    const first = firstAfter(song.notes, from - longest);
    const visible: StringNote[] = [];
    for (let i = first; i < song.notes.length; i++) {
      const note = song.notes[i];
      if (!note || note.start > to) {
        break;
      }
      if (note.end > from + 1e-6) {
        visible.push(note);
      }
    }
    for (const note of visible) {
      paintBody(river, note);
    }
    for (let i = visible.length - 1; i >= 0; i--) {
      const note = visible[i];
      if (note) {
        paintHead(river, note);
      }
    }
    if (!song.part) {
      paintStrokes(river, from, to);
    }
    c.restore();
    paintChords(river, from, to, head);
    if (lying) {
      paintWords(river, from, to, height - (low ? 24 : 34));
    } else {
      paintPhrase(frame, song, {
        x: 16,
        y: height - foot + 38,
        width: width - 32,
        size: 24,
        center: true,
      });
    }
  };
}

function paintBars(river: River, from: number, to: number, long: number) {
  const { frame, lying, gap, edge, song } = river;
  const { c, ink } = frame;
  const wide = gap * song.strings;
  for (let quarter = Math.ceil(from * 4 - 0.4); quarter < to * 4; quarter++) {
    const at = flow(river, quarter / 4);
    if (at < 0 || at > long) {
      continue;
    }
    c.fillStyle = ink.text;
    c.globalAlpha = quarter % 4 === 0 ? 0.22 : 0.07;
    if (lying) {
      c.fillRect(at - 0.75, edge + gap / 2, 1.5, wide - gap);
    } else {
      c.fillRect(edge + gap / 2, at - 0.75, wide - gap, 1.5);
    }
  }
  c.globalAlpha = 1;
}

function paintStrings(river: River) {
  const { frame, lying, song } = river;
  const { c, ink, width, height } = frame;
  c.fillStyle = ink.string;
  c.globalAlpha = 0.6;
  for (let string = 1; string <= song.strings; string++) {
    const at = lane(river, string);
    const thick = 1 + (string - 1) * 0.4;
    if (lying) {
      c.fillRect(0, at - thick / 2, width, thick);
    } else {
      c.fillRect(at - thick / 2, 0, thick, height - 118);
    }
  }
  c.globalAlpha = 1;
}

function paintLine(river: River) {
  const { frame, lying, edge, gap, song, r } = river;
  const { c, ink, bar } = frame;
  const at = flow(river, bar);
  const wide = gap * song.strings;
  c.fillStyle = ink.accent;
  c.globalAlpha = 0.2;
  c.beginPath();
  if (lying) {
    c.roundRect(at - r - 5, edge, r * 2 + 10, wide, r + 5);
  } else {
    c.roundRect(edge, at - r - 5, wide, r * 2 + 10, r + 5);
  }
  c.fill();
  c.globalAlpha = 1;
}

/** Where the head of a note is: it waits at the line for as long as the note is held. */
function headAt(river: River, { start, end }: StringNote) {
  const { bar, still } = river.frame;
  const held = !still && bar > start && bar < end;
  return flow(river, held ? bar : start);
}

function paintBody(river: River, note: StringNote) {
  const { frame, lying, r } = river;
  const { c, ink, bar } = frame;
  const a = headAt(river, note);
  const b = flow(river, note.end) + (lying ? -5 : 5);
  if (lying ? b <= a : b >= a) {
    return;
  }
  const at = lane(river, note.string);
  const half = r * (note.fret === "x" ? 0.2 : 0.42);
  c.fillStyle = noteColour(ink, note.finger);
  c.globalAlpha =
    (note.finger ? 0.36 : 0.16) *
    (bar > note.start && bar < note.end ? 1.5 : 1);
  c.beginPath();
  if (lying) {
    c.roundRect(a, at - half, b - a, half * 2, half);
  } else {
    c.roundRect(at - half, b, half * 2, a - b, half);
  }
  c.fill();
  c.globalAlpha = 1;
}

function paintHead(river: River, note: StringNote) {
  const { frame, lying, scale } = river;
  const { c, ink, bar, still } = frame;
  // Only what is new is said aloud; a finger that stays put is a smaller dot.
  const r = river.r * (note.again ? 0.66 : 1);
  const along = headAt(river, note);
  const across = lane(river, note.string);
  const x = lying ? along : across;
  const y = lying ? across : along;
  const age = bar - note.start;
  if (bar > note.start) {
    // It gives way to the next note on its string.
    c.globalAlpha = Math.min(
      clamp((note.end - bar) / FADE, 0, 1),
      clamp(((note.next - bar) * scale) / river.r - 1.1, 0, 1),
    );
  }
  if (age >= 0 && age < SPLASH && !still) {
    c.strokeStyle = noteColour(ink, note.finger);
    c.lineWidth = 3;
    const share = age / SPLASH;
    c.globalAlpha *= 1 - share;
    c.beginPath();
    c.arc(x, y, r * (1 + share * 0.55), 0, TAU);
    c.stroke();
    c.globalAlpha /= 1 - share;
  }
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  if (note.finger) {
    c.fillStyle = ink.finger[note.finger];
    c.fill();
    c.fillStyle = ink.background;
  } else {
    c.fillStyle = ink.background;
    c.fill();
    c.strokeStyle = ink.text;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(x, y, r - 1, 0, TAU);
    c.stroke();
    c.fillStyle = ink.text;
  }
  c.font = `700 ${Math.round(r * 1.12)}px ${ink.font}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(note.fret === "x" ? "×" : String(note.fret), x, y + r * 0.07);
  c.globalAlpha = 1;
}

/** Arrows of the strumming hand beside the strings. */
function paintStrokes(river: River, from: number, to: number) {
  const { frame, lying, song, edge, gap } = river;
  const { c, ink, bar, still } = frame;
  const across = edge + gap * song.strings + (lying ? 8 : 26);
  c.lineCap = "round";
  c.lineJoin = "round";
  for (const { at, down, muted, accent } of song.strokes) {
    if (at < from - 0.12 || at > to) {
      continue;
    }
    const along = flow(river, at);
    const age = bar - at;
    const x = lying ? along : across;
    const y = lying ? across : along;
    const size =
      (accent ? 13 : 10) * (age > 0 && age < 0.1 && !still ? 1.25 : 1);
    c.strokeStyle = age >= 0 && age < 0.1 ? ink.chord : ink.text;
    c.globalAlpha = age > 0 ? clamp(1 - age / 0.12, 0, 1) : muted ? 0.4 : 0.85;
    c.lineWidth = accent ? 4 : 2.75;
    const tip = down ? size : -size;
    c.beginPath();
    c.moveTo(x, y - tip);
    c.lineTo(x, y + tip);
    c.moveTo(x - size * 0.55, y + tip * 0.4);
    c.lineTo(x, y + tip);
    c.lineTo(x + size * 0.55, y + tip * 0.4);
    c.stroke();
  }
  c.globalAlpha = 1;
}

/** Chord names travel with their bars; the one being played waits at the line. */
function paintChords(river: River, from: number, to: number, head: number) {
  const { frame, lying, song, line } = river;
  const { c, ink, bar, still, height } = frame;
  const size = height < 420 ? 24 : lying ? 38 : 34;
  c.font = `650 ${size}px ${ink.font}`;
  c.textBaseline = "middle";
  c.textAlign = "left";
  let limit = Infinity;
  for (let i = song.chords.length - 1; i >= 0; i--) {
    const span = song.chords[i];
    if (!span || span.start > to) {
      continue;
    }
    if (span.end <= from + 1e-6) {
      break;
    }
    const now = bar >= span.start && bar < span.end;
    c.fillStyle = now ? ink.chord : ink.text;
    c.globalAlpha = now ? 1 : 0.55;
    if (lying) {
      const wide = c.measureText(span.chord).width;
      const x = Math.min(
        limit - wide - 14,
        now && !still ? line - river.r : flow(river, span.start) - river.r,
      );
      c.fillText(span.chord, x, head * 0.55);
      limit = x;
    } else if (now) {
      c.fillText(span.chord, 18, head * 0.5);
    } else if (limit === Infinity || span.start - bar < 8) {
      limit = span.start;
    }
  }
  if (!lying) {
    // On a tall screen the names stay on top: this one and the next.
    const next = song.chords[firstAfter(song.chords, bar)];
    if (next) {
      c.font = `600 ${size * 0.7}px ${ink.font}`;
      c.textAlign = "right";
      c.fillStyle = ink.muted;
      c.globalAlpha = 1;
      c.fillText(next.chord, frame.width - 18, head * 0.5);
    }
  }
  c.globalAlpha = 1;
}

/** Words float under the strings, each over the moment it is sung. */
function paintWords(river: River, from: number, to: number, y: number) {
  const { frame, song, line } = river;
  const { c, ink, bar, height } = frame;
  const size = height < 420 ? 20 : 28;
  c.font = `500 ${size}px ${ink.font}`;
  c.textAlign = "left";
  c.textBaseline = "middle";
  let after = -Infinity;
  let row = -1;
  let i = Math.max(0, firstAfter(song.words, from - 1.2) - 1);
  for (; i < song.words.length; i++) {
    const word = song.words[i];
    if (!word || word.start > to) {
      break;
    }
    const natural = flow(river, word.start) - 4;
    const x =
      word.row === row
        ? Math.max(natural, after)
        : Math.max(natural, after + size);
    row = word.row;
    const wide = c.measureText(word.text).width;
    after = x + wide + size * 0.28;
    const sung = bar >= word.start && bar < word.end;
    c.fillStyle = sung ? ink.chord : ink.text;
    c.globalAlpha = sung
      ? 1
      : word.end <= bar
        ? clamp(0.5 - (line - x) / 300, 0, 0.5)
        : 0.8;
    c.fillText(word.text, x, y);
  }
  c.globalAlpha = 1;
}
