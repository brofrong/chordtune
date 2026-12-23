import type { Tone } from "./tone";

/** Turning one knob for this long without a pause is one step back. */
const SAME_GESTURE_MS = 900;
const MOST_STEPS = 100;

type Side = {
  past: readonly Tone[];
  now: Tone;
  future: readonly Tone[];
  /** What the last change touched, and when. */
  last: { key: string; at: number } | null;
};

/** Two sounds to compare, each with its own way back. `b` starts as a copy of `a`. */
export type ToneHistory = { side: "a" | "b"; a: Side; b: Side | null };

const side = (now: Tone): Side => ({ past: [], now, future: [], last: null });

export function startHistory(tone: Tone): ToneHistory {
  return { side: "a", a: side(tone), b: null };
}

const current = (history: ToneHistory): Side =>
  history.side === "b" && history.b ? history.b : history.a;

const replace = (history: ToneHistory, next: Side): ToneHistory => ({
  ...history,
  [history.side]: next,
});

export const toneNow = (history: ToneHistory): Tone => current(history).now;
export const canUndo = (history: ToneHistory) =>
  current(history).past.length > 0;
export const canRedo = (history: ToneHistory) =>
  current(history).future.length > 0;

/** `key` names what is being changed: a run of changes to the same thing is one step. */
export function change(
  history: ToneHistory,
  tone: Tone,
  { key, at }: { key?: string; at: number },
): ToneHistory {
  const { past, now, last } = current(history);
  if (tone === now) return history;
  const goesOn =
    key !== undefined && last?.key === key && at - last.at < SAME_GESTURE_MS;
  return replace(history, {
    past: goesOn ? past : [...past, now].slice(-MOST_STEPS),
    now: tone,
    future: [],
    last: key === undefined ? null : { key, at },
  });
}

export function undo(history: ToneHistory): ToneHistory {
  const { past, now, future } = current(history);
  const before = past.at(-1);
  if (!before) return history;
  return replace(history, {
    past: past.slice(0, -1),
    now: before,
    future: [now, ...future],
    last: null,
  });
}

export function redo(history: ToneHistory): ToneHistory {
  const { past, now, future } = current(history);
  const [next, ...rest] = future;
  if (!next) return history;
  return replace(history, {
    past: [...past, now],
    now: next,
    future: rest,
    last: null,
  });
}

export function switchSide(
  history: ToneHistory,
  to: ToneHistory["side"],
): ToneHistory {
  if (to === history.side) return history;
  return {
    ...history,
    side: to,
    b: history.b ?? side(history.a.now),
  };
}
