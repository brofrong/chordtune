import type { Shape } from "@chordtune/chord-sheet";

import type { Contact, Finger, FretWindow, Spot } from "./fingers";
import type { Frame, Ink } from "./stage";
import { mix } from "./stage";

/**
 * A piece of the neck on the canvas. It lies like a tab, the thinnest string on top and the nut
 * on the left, or stands like a chord diagram, the thickest string on the left and the nut on top.
 */
export type Neck = {
  x: number;
  y: number;
  width: number;
  height: number;
  lying: boolean;
  strings: number;
  view: FretWindow;
};

const INLAYS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const TAU = Math.PI * 2;

/** Along the neck in pixels for a fret line; 0 is the nut. Real frets get narrower. */
function along({ view }: Neck, line: number): number {
  const at = (fret: number) => 1 - 2 ** (-fret / 17);
  const from = at(view.from - 1);
  const to = at(view.from - 1 + view.frets);
  return (at(line) - from) / (to - from);
}

/** Where a finger stands for `fret` on `string`: just behind the wire. */
export function onNeck(neck: Neck, string: number, fret: number) {
  const { x, y, width, height, lying, strings } = neck;
  const u = mix(along(neck, fret - 1), along(neck, fret), 0.56);
  const v = (string - 0.5) / strings;
  return lying
    ? { x: x + u * width, y: y + v * height }
    : { x: x + (1 - v) * width, y: y + u * height };
}

export const stringGap = ({ lying, width, height, strings }: Neck) =>
  (lying ? height : width) / strings;

export function paintNeck(
  { c, ink }: Frame,
  neck: Neck,
  shape: Shape | null = null,
) {
  const { x, y, width, height, lying, strings, view } = neck;
  const gap = stringGap(neck);
  const long = lying ? width : height;
  const wide = lying ? height : width;
  c.save();
  c.beginPath();
  c.roundRect(x, y, width, height, Math.min(18, gap * 0.4));
  c.fillStyle = ink.neck;
  c.fill();
  c.clip();
  // From here on `u` runs along the neck and `v` across it.
  const bar = (u: number, v: number, du: number, dv: number) =>
    lying ? c.fillRect(x + u, y + v, du, dv) : c.fillRect(x + v, y + u, dv, du);

  const first = Math.floor(view.from);
  const last = Math.ceil(view.from + view.frets);
  c.fillStyle = ink.text;
  for (let fret = first; fret <= last; fret++) {
    const middle = ((along(neck, fret - 1) + along(neck, fret)) / 2) * long;
    c.globalAlpha = 0.1;
    if (INLAYS.has(fret)) {
      dot(c, neck, middle, wide / 2, gap * 0.2);
    } else if (fret === 12) {
      dot(c, neck, middle, wide * 0.3, gap * 0.2);
      dot(c, neck, middle, wide * 0.7, gap * 0.2);
    }
  }
  for (let line = first - 1; line <= last; line++) {
    const u = along(neck, line) * long;
    if (line === 0) {
      c.globalAlpha = 0.85;
      bar(u, 0, 7, wide);
    } else {
      c.globalAlpha = 0.24;
      bar(u - 1.25, 0, 2.5, wide);
    }
  }
  c.fillStyle = ink.string;
  for (let string = 1; string <= strings; string++) {
    const silent = shape?.[strings - string] === null;
    const thick = 1.2 + (string - 1) * (strings > 4 ? 0.5 : 0.9);
    const v = lying
      ? ((string - 0.5) / strings) * wide
      : (1 - (string - 0.5) / strings) * wide;
    c.globalAlpha = silent ? 0.22 : 0.85;
    bar(0, v - thick / 2, long, thick);
  }
  c.restore();
}

function dot(
  c: CanvasRenderingContext2D,
  { x, y, lying }: Neck,
  u: number,
  v: number,
  r: number,
) {
  c.beginPath();
  c.arc(x + (lying ? u : v), y + (lying ? v : u), r, 0, TAU);
  c.fill();
}

/** Fret numbers where the inlays are, past the edge of the neck. */
export function paintFretNumbers({ c, ink }: Frame, neck: Neck, size = 13) {
  const { x, y, width, height, lying, view } = neck;
  c.font = `500 ${size}px ${ink.font}`;
  c.fillStyle = ink.muted;
  c.textBaseline = "middle";
  c.textAlign = "center";
  for (let fret = Math.ceil(view.from); fret < view.from + view.frets; fret++) {
    if (!INLAYS.has(fret) && fret !== 12 && fret !== Math.ceil(view.from)) {
      continue;
    }
    const u = (along(neck, fret - 1) + along(neck, fret)) / 2;
    if (u < 0.02 || u > 0.98) {
      continue;
    }
    if (lying) {
      c.fillText(String(fret), x + u * width, y + height + size);
    } else {
      c.fillText(String(fret), x - size, y + u * height);
    }
  }
}

/** Rings and crosses before the nut: strings that sound open and strings to leave alone. */
export function paintOpen({ c, ink }: Frame, neck: Neck, shape: Shape) {
  const { x, y, width, height, lying, strings } = neck;
  const r = Math.min(8, stringGap(neck) * 0.2);
  c.lineWidth = 2;
  shape.forEach((fret, index) => {
    if (fret !== null && fret > 0) {
      return;
    }
    const v = (strings - index - 0.5) / strings;
    const cx = lying ? x - r - 8 : x + (1 - v) * width;
    const cy = lying ? y + v * height : y - r - 7;
    c.beginPath();
    c.strokeStyle = fret === 0 ? ink.text : ink.muted;
    if (fret === 0) {
      c.arc(cx, cy, r, 0, TAU);
    } else {
      const d = r * 0.75;
      c.moveTo(cx - d, cy - d);
      c.lineTo(cx + d, cy + d);
      c.moveTo(cx + d, cy - d);
      c.lineTo(cx - d, cy + d);
    }
    c.stroke();
  });
}

/** A fingertip, or a finger lying across strings. */
function tipPath(
  c: CanvasRenderingContext2D,
  neck: Neck,
  { string, until, fret }: Pick<Spot, "string" | "until" | "fret">,
  r: number,
) {
  const a = onNeck(neck, string, fret);
  const b = onNeck(neck, until, fret);
  c.beginPath();
  c.roundRect(
    Math.min(a.x, b.x) - r,
    Math.min(a.y, b.y) - r,
    Math.abs(a.x - b.x) + r * 2,
    Math.abs(a.y - b.y) + r * 2,
    r,
  );
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, a };
}

export const tipSize = (neck: Neck) => {
  const fret = (neck.lying ? neck.width : neck.height) / neck.view.frets;
  return Math.min(stringGap(neck) * 0.46, fret * 0.4, 30);
};

/** Where a finger is going, drawn before it gets there. */
export function paintGoal(
  { c, ink }: Frame,
  neck: Neck,
  goal: Pick<Contact, "finger" | "string" | "until" | "fret">,
) {
  const r = tipSize(neck) - 2;
  tipPath(c, neck, goal, r);
  c.strokeStyle = ink.finger[goal.finger];
  c.lineWidth = 3;
  c.setLineDash([5, 5]);
  c.stroke();
  c.setLineDash([]);
}

export function paintFinger(
  { c, ink }: Frame,
  neck: Neck,
  spot: Pick<Spot, "string" | "until" | "fret" | "down"> & { finger: Finger },
  label: string | null = String(spot.finger),
) {
  const { down, finger } = spot;
  const r = tipSize(neck) * mix(0.72, 1, down);
  c.save();
  c.globalAlpha *= mix(0.4, 1, down);
  const { a } = tipPath(c, neck, spot, r);
  c.fillStyle = ink.finger[finger];
  c.fill();
  if (label) {
    c.fillStyle = ink.background;
    c.font = `700 ${Math.round(r * 1.15)}px ${ink.font}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(label, a.x, a.y + r * 0.07);
  }
  c.restore();
}

/** Colour of a note: its finger, or the text colour for an open string. */
export const noteColour = (ink: Ink, finger: Finger | null) =>
  finger ? ink.finger[finger] : ink.text;
