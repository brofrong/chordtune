import { useState } from "react";

const kept = new Map<string, unknown>();

/** State that outlives its page, so coming back from a song finds the list as it was left. */
export function useKept<T>(
  key: string,
  initial: T,
): [value: T, set: (value: T) => void] {
  const [value, setValue] = useState<T>(() =>
    kept.has(key) ? (kept.get(key) as T) : initial,
  );
  return [
    value,
    (next) => {
      kept.set(key, next);
      setValue(next);
    },
  ];
}
