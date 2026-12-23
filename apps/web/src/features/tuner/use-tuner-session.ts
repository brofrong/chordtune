"use client";

import type { AnalyzerSettings } from "@chordtune/audio";
import {
  startTunerSession,
  TunerError,
  type TunerErrorCode,
  type TunerSession,
} from "@chordtune/audio/browser";
import { useCallback, useEffect, useRef, useState } from "react";

import { FrameStore } from "./frame-store";

export type TunerStatus = "idle" | "starting" | "listening" | "error";

/** Turned off by hand: do not turn on by itself until the site is opened again. */
let keepOff = false;

async function microphonePermission(): Promise<PermissionStatus | null> {
  try {
    return await navigator.permissions.query({ name: "microphone" });
  } catch {
    // Older browsers do not know the name.
    return null;
  }
}

/**
 * The microphone of the tuner. It turns on by itself when it was allowed before, pauses while
 * the page is hidden and comes back with it.
 */
export function useTunerSession(settings: AnalyzerSettings) {
  const [store] = useState(() => new FrameStore());
  const [status, setStatus] = useState<TunerStatus>("idle");
  const [error, setError] = useState<TunerErrorCode | null>(null);
  const sessionRef = useRef<TunerSession | null>(null);
  const settingsRef = useRef(settings);
  const deafUntilRef = useRef(0);
  // Bumped by close() so a start that is still awaiting the permission prompt gets discarded.
  const generationRef = useRef(0);
  const startingRef = useRef(false);

  const { a4, minHz, maxHz, debug } = settings;
  useEffect(() => {
    const next = { a4, minHz, maxHz, debug };
    settingsRef.current = next;
    sessionRef.current?.update(next);
  }, [a4, minHz, maxHz, debug]);

  const close = useCallback(() => {
    generationRef.current += 1;
    startingRef.current = false;
    sessionRef.current?.stop();
    sessionRef.current = null;
    setStatus("idle");
  }, []);

  /** `quietly`: nobody pressed anything, so a refusal is not an error to show. */
  const open = useCallback(
    async (quietly: boolean): Promise<TunerErrorCode | null> => {
      if (sessionRef.current || startingRef.current) {
        return null;
      }
      const generation = ++generationRef.current;
      startingRef.current = true;
      setStatus("starting");
      setError(null);
      try {
        const session = await startTunerSession({
          settings: settingsRef.current,
          onFrame: (frame) => {
            if (performance.now() >= deafUntilRef.current) {
              store.push(frame);
            }
          },
          onEnd: () => {
            sessionRef.current = null;
            setError("no-device");
            setStatus("error");
          },
        });
        if (generation !== generationRef.current) {
          session.stop();
          return null;
        }
        startingRef.current = false;
        sessionRef.current = session;
        setStatus("listening");
        return null;
      } catch (caught) {
        const code = caught instanceof TunerError ? caught.code : "unknown";
        if (generation === generationRef.current) {
          startingRef.current = false;
          setError(quietly ? null : code);
          setStatus(quietly ? "idle" : "error");
        }
        return code;
      }
    },
    [store],
  );

  const start = useCallback(() => {
    keepOff = false;
    void open(false);
  }, [open]);

  const stop = useCallback(() => {
    keepOff = true;
    close();
  }, [close]);

  /** Lets a sound of our own pass: the tuner must not read its own reference tone. */
  const ignoreFor = useCallback((ms: number) => {
    deafUntilRef.current = performance.now() + ms;
  }, []);

  useEffect(() => {
    let alive = true;
    let permission: PermissionStatus | null = null;
    let comeBack = false;

    const dropGesture = () => {
      removeEventListener("pointerup", onGesture);
      removeEventListener("keydown", onGesture);
    };
    const onGesture = () => {
      dropGesture();
      void openQuietly();
    };
    const openQuietly = async () => {
      if (keepOff || document.visibilityState === "hidden") {
        return;
      }
      const code = await open(true);
      if (alive && code === "needs-gesture") {
        addEventListener("pointerup", onGesture);
        addEventListener("keydown", onGesture);
      }
    };
    const onPermission = () => {
      if (permission?.state === "granted") {
        void openQuietly();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        comeBack = sessionRef.current != null;
        close();
      } else if (comeBack) {
        void openQuietly();
      }
    };

    void microphonePermission().then((found) => {
      if (!alive || !found) {
        return;
      }
      permission = found;
      permission.addEventListener("change", onPermission);
      onPermission();
    });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      dropGesture();
      permission?.removeEventListener("change", onPermission);
      document.removeEventListener("visibilitychange", onVisibility);
      close();
    };
  }, [open, close]);

  // Both hands are on the guitar: the screen must not go dark.
  useEffect(() => {
    if (status !== "listening") {
      return;
    }
    let released = false;
    let lock: WakeLockSentinel | null = null;
    // Some browsers have no wake lock, others refuse it on a low battery.
    void navigator.wakeLock
      ?.request("screen")
      .then((sentinel) => {
        lock = sentinel;
        if (released) {
          void sentinel.release();
        }
      })
      .catch(() => {});
    return () => {
      released = true;
      void lock?.release().catch(() => {});
    };
  }, [status]);

  return { store, status, error, start, stop, ignoreFor };
}
