import { useEffect, useState, useSyncExternalStore } from "react";

const PHONE = "(max-width: 767px)";

/** A phone: a pad for the thumb instead of keys. */
export function useCompact(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = matchMedia(PHONE);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => matchMedia(PHONE).matches,
    () => false,
  );
}

/** What the keyboard of a phone leaves of the screen; `null` while it takes nothing. */
export function useVisibleHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) {
      return;
    }
    const measure = () =>
      setHeight(
        view.height < window.innerHeight - 80 ? Math.round(view.height) : null,
      );
    view.addEventListener("resize", measure);
    return () => view.removeEventListener("resize", measure);
  }, []);
  return height;
}
