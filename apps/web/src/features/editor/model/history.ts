const LIMIT = 200;
const MERGE_MS = 900;

export type History<T> = {
  past: readonly T[];
  present: T;
  future: readonly T[];
  /** Edits with the same key right after each other are undone as one. */
  merge: string | null;
  at: number;
};

export const startHistory = <T>(present: T): History<T> => ({
  past: [],
  present,
  future: [],
  merge: null,
  at: 0,
});

export function commit<T>(
  history: History<T>,
  next: T,
  merge: string | null = null,
  now = Date.now(),
): History<T> {
  if (next === history.present) {
    return history;
  }
  const joined =
    merge !== null &&
    merge === history.merge &&
    now - history.at < MERGE_MS &&
    history.past.length > 0;
  return {
    past: joined
      ? history.past
      : [...history.past.slice(1 - LIMIT), history.present],
    present: next,
    future: [],
    merge,
    at: now,
  };
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past.at(-1);
  return previous === undefined
    ? history
    : {
        past: history.past.slice(0, -1),
        present: previous,
        future: [history.present, ...history.future],
        merge: null,
        at: 0,
      };
}

export function redo<T>(history: History<T>): History<T> {
  const [next, ...future] = history.future;
  return next === undefined
    ? history
    : {
        past: [...history.past, history.present],
        present: next,
        future,
        merge: null,
        at: 0,
      };
}

/** The same moment said in another way, not a step of its own. */
export const amend = <T>(history: History<T>, present: T): History<T> => ({
  ...history,
  present,
});
