"use client";

import { useEffect } from "react";

/** Keeps the screen on while `active`, where the browser supports it. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (
      !active ||
      typeof navigator === "undefined" ||
      !("wakeLock" in navigator)
    ) {
      return;
    }
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    // The browser drops the lock of a page that goes out of sight, so it is asked for on return.
    const request = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      navigator.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (cancelled) {
            void sentinel.release();
          } else {
            lock = sentinel;
          }
        })
        .catch(() => {});
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, [active]);
}
