"use client";

import { useEffect, useRef } from "react";

import type { SongPlayer } from "@/features/player/engine";

import type { Finger } from "./fingers";

/** Colours of the page's scheme and theme for a canvas. */
export type Ink = {
  background: string;
  surface: string;
  surface2: string;
  text: string;
  muted: string;
  accent: string;
  chord: string;
  onAccent: string;
  neck: string;
  string: string;
  good: string;
  /** A colour a finger; fills carry text in `background`. */
  finger: Record<Finger, string>;
  hues: string[];
  font: string;
};

const NAMES = {
  background: "--background",
  surface: "--surface",
  surface2: "--surface-2",
  text: "--foreground",
  muted: "--muted-foreground",
  accent: "--primary",
  chord: "--chord",
  onAccent: "--primary-foreground",
  neck: "--neck",
  string: "--neck-string",
  good: "--tune-in",
} as const;

function readInk(element: Element): Ink {
  const style = getComputedStyle(element);
  const get = (name: string) => style.getPropertyValue(name).trim();
  const colours = Object.fromEntries(
    Object.entries(NAMES).map(([key, name]) => [key, get(name)]),
  ) as Record<keyof typeof NAMES, string>;
  return {
    ...colours,
    finger: {
      1: get("--rhythm-2"),
      2: get("--rhythm-3"),
      3: get("--rhythm-1"),
      4: get("--rhythm-5"),
    },
    hues: [2, 1, 5, 3, 6, 7, 4, 8].map((hue) => get(`--rhythm-${hue}`)),
    font: style.fontFamily,
  };
}

export type Frame = {
  c: CanvasRenderingContext2D;
  ink: Ink;
  width: number;
  height: number;
  /** Place in the song. */
  bar: number;
  /** Less motion was asked for. */
  still: boolean;
  /** Milliseconds, for what moves on its own. */
  now: number;
};

/** Paints one frame; `true` asks for another one even if the song stands. */
export type Paint = (frame: Frame) => boolean | void;

/**
 * A canvas that follows the song. It is painted in the player's own frame while the song moves,
 * and only when something changed while it stands.
 */
export function useStage(player: SongPlayer, paint: Paint) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const c = element?.getContext("2d");
    if (!element || !c) {
      return;
    }
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let ink = readInk(element);
    let width = 0;
    let height = 0;
    let queued = 0;
    let painted = -1;

    const draw = (now: number) => {
      if (width === 0 || height === 0 || painted === now) {
        return;
      }
      painted = now;
      const scale = Math.min(3, window.devicePixelRatio || 1);
      c.setTransform(scale, 0, 0, scale, 0, 0);
      c.clearRect(0, 0, width, height);
      const more = paint({
        c,
        ink,
        width,
        height,
        bar: player.position(),
        still: calm.matches,
        now,
      });
      if (more) {
        ask();
      }
    };
    const ask = () => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(draw);
    };
    const resize = () => {
      const scale = Math.min(3, window.devicePixelRatio || 1);
      width = element.clientWidth;
      height = element.clientHeight;
      element.width = Math.round(width * scale);
      element.height = Math.round(height * scale);
      draw(performance.now());
    };
    const theme = () => {
      ink = readInk(element);
      ask();
    };

    const size = new ResizeObserver(resize);
    size.observe(element);
    const look = new MutationObserver(theme);
    look.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-palette"],
    });
    calm.addEventListener("change", ask);
    void document.fonts.ready.then(ask);
    // Playing calls this inside its own frame; a jump calls it from anywhere.
    const leave = player.onFrame(() => {
      if (player.getState().playing) {
        cancelAnimationFrame(queued);
        draw(performance.now());
      } else {
        ask();
      }
    });
    return () => {
      leave();
      cancelAnimationFrame(queued);
      size.disconnect();
      look.disconnect();
      calm.removeEventListener("change", ask);
    };
  }, [player, paint]);

  return canvas;
}

export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

export const mix = (a: number, b: number, x: number) => a + (b - a) * x;

export const ease = (x: number) => {
  const t = clamp(x, 0, 1);
  return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
};

/** Sets a font that fits `width`, no larger than `size`; returns its size. */
export function fitFont(
  { c, ink }: Frame,
  text: string,
  size: number,
  width: number,
  weight = 600,
): number {
  c.font = `${weight} ${size}px ${ink.font}`;
  const wide = c.measureText(text).width;
  const fitted = wide > width ? Math.floor((size * width) / wide) : size;
  c.font = `${weight} ${fitted}px ${ink.font}`;
  return fitted;
}

/** First index whose start is after `bar`; the list is sorted by start. */
export function firstAfter(
  list: readonly { start: number }[],
  bar: number,
): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid]?.start ?? 0) <= bar) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}
