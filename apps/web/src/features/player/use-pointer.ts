"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type { SongPlayer } from "./engine";
import { type Sheet, spotFinder } from "./sheet";

type Box = { x: number; y: number; width: number; height: number };
/** A bar on the page: one box a row it is on, and how wide it is altogether. */
type Place = { boxes: Box[]; width: number; chords: HTMLElement[] };

/** The bar being played is kept at this share of the screen from the top. */
const READING_LINE = 0.3;
/** Near enough to the reading line for the page to take over again. */
const NEAR = 0.22;
const GLIDE_SEC = 0.22;
const SCROLL_KEYS = new Set([
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
]);
/** How far the highlight reaches past the letters. */
const PAD = 5;

/**
 * Moves the highlight, the pointer and the page with the song. All of it goes straight to the
 * DOM: a long song has hundreds of bars and must not render sixty times a second.
 */
export function usePointer({
  rootRef,
  lightRef,
  lineRef,
  player,
  sheet,
  layout,
  playing,
}: {
  rootRef: RefObject<HTMLElement | null>;
  /** The soft background of the bar being played. */
  lightRef: RefObject<HTMLElement | null>;
  lineRef: RefObject<HTMLElement | null>;
  player: SongPlayer;
  sheet: Sheet;
  /** Changes whenever bars may have moved for a reason other than a new width. */
  layout: unknown;
  playing: boolean;
}) {
  const [away, setAway] = useState(false);
  const following = useRef(true);
  const row = useRef<number | null>(null);
  const glide = useRef(0);

  const scrollToRow = useCallback(
    (instant = false) => {
      const element = rootRef.current;
      if (!element || row.current === null) {
        return;
      }
      cancelAnimationFrame(glide.current);
      const goal = () =>
        element.getBoundingClientRect().top +
        window.scrollY +
        (row.current ?? 0) -
        window.innerHeight * READING_LINE;
      if (
        instant ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        window.scrollTo(0, goal());
        return;
      }
      const to = Math.max(0, goal());
      let y = window.scrollY;
      let last = performance.now();
      const step = (now: number) => {
        if (!following.current) {
          return;
        }
        y += (to - y) * (1 - Math.exp(-(now - last) / 1000 / GLIDE_SEC));
        last = now;
        if (Math.abs(to - y) < 0.6) {
          window.scrollTo(0, to);
          return;
        }
        window.scrollTo(0, y);
        glide.current = requestAnimationFrame(step);
      };
      glide.current = requestAnimationFrame(step);
    },
    [rootRef],
  );

  const comeBack = useCallback(() => {
    following.current = true;
    setAway(false);
    scrollToRow();
  }, [scrollToRow]);

  // The viewer's hand wins over the song.
  useEffect(() => {
    if (!playing) {
      return;
    }
    following.current = true;
    setAway(false);
    const leave = () => {
      following.current = false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) {
        leave();
      }
    };
    const onScroll = () => {
      const element = rootRef.current;
      if (following.current || !element || row.current === null) {
        return;
      }
      const at = element.getBoundingClientRect().top + row.current;
      const near =
        Math.abs(at / window.innerHeight - READING_LINE) < NEAR ||
        window.innerHeight >= document.documentElement.scrollHeight;
      following.current = near;
      setAway(!near);
    };
    window.addEventListener("wheel", leave, { passive: true });
    window.addEventListener("touchmove", leave, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", leave);
      window.removeEventListener("touchmove", leave);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(glide.current);
      setAway(false);
    };
  }, [playing, rootRef]);

  useEffect(() => {
    const element = rootRef.current;
    const lightBox = lightRef.current;
    const pointer = lineRef.current;
    if (!element || !lightBox || !pointer) {
      return;
    }
    const find = spotFinder(sheet);
    const places = new Map<number, Place>();
    let shown = "";
    let chord: HTMLElement | null = null;
    let started = player.position() > 0;

    const measure = () => {
      places.clear();
      const origin = element.getBoundingClientRect();
      for (const cell of element.querySelectorAll<HTMLElement>("[data-cell]")) {
        // Letters of an inline bar are lower than its chord: reach up to it.
        const inline = getComputedStyle(cell).display === "inline";
        const up = inline
          ? Number.parseFloat(getComputedStyle(cell).fontSize) * 1.22
          : 0;
        const boxes = Array.from(cell.getClientRects())
          .filter(({ width }) => width > 1)
          .map((rect) => ({
            x: rect.left - origin.left,
            y: rect.top - origin.top - up,
            width: rect.width,
            height: rect.height + up,
          }));
        places.set(Number(cell.dataset.cell), {
          boxes,
          width: boxes.reduce((sum, box) => sum + box.width, 0),
          chords: Array.from(
            cell.querySelectorAll<HTMLElement>("[data-chord]"),
          ),
        });
      }
      shown = "";
    };

    const draw = (bar: number) => {
      started ||= bar > 0 || player.getState().playing;
      const spot = find(bar);
      const place = spot ? places.get(spot.cell) : undefined;
      if (!spot || !place || place.boxes.length === 0 || !started) {
        return;
      }
      let x = spot.part * place.width;
      let index = 0;
      while (
        index < place.boxes.length - 1 &&
        x > (place.boxes[index]?.width ?? 0)
      ) {
        x -= place.boxes[index]?.width ?? 0;
        index++;
      }
      const box = place.boxes[index];
      if (!box) {
        return;
      }
      pointer.style.transform = `translate(${box.x + Math.min(x, box.width)}px, ${box.y}px)`;

      const next =
        place.chords[Math.floor(spot.part * place.chords.length)] ?? null;
      if (next !== chord) {
        chord?.removeAttribute("data-on");
        next?.setAttribute("data-on", "");
        chord = next;
      }
      const key = `${spot.cell}:${index}`;
      if (key === shown) {
        return;
      }
      const sameRow = row.current !== null && Math.abs(row.current - box.y) < 4;
      const first = shown === "";
      shown = key;
      pointer.style.height = `${box.height}px`;
      pointer.style.opacity = "1";
      lightBox.style.transitionDuration = sameRow && !first ? "" : "0s";
      lightBox.style.transform = `translate(${box.x - PAD}px, ${box.y - 2}px)`;
      lightBox.style.width = `${box.width + PAD * 2}px`;
      lightBox.style.height = `${box.height + 4}px`;
      lightBox.style.opacity = "1";
      if (!sameRow || first) {
        row.current = box.y;
        if (following.current && player.getState().playing) {
          scrollToRow();
        }
      }
    };

    measure();
    const stop = player.onFrame(draw);
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      measure();
      // A new width moves the rows: the song must not jump away from the eyes.
      const moved = width !== element.clientWidth;
      width = element.clientWidth;
      draw(player.position());
      if (moved && following.current && player.getState().playing) {
        scrollToRow(true);
      }
    });
    observer.observe(element);
    return () => {
      stop();
      observer.disconnect();
      chord?.removeAttribute("data-on");
      row.current = null;
    };
  }, [rootRef, lightRef, lineRef, player, sheet, layout, scrollToRow]);

  return { away, comeBack };
}
