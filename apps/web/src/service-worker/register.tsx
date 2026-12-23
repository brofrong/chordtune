"use client";

import { useEffect } from "react";

const UPDATE_EVERY_MS = 60 * 60 * 1000;

/**
 * Lets the site open without a network. Only the production web build has a worker: in development
 * it would serve yesterday's code, and the app carries its files with it. A worker left on this
 * address by a production build is removed in development.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const { serviceWorker } = navigator;
    if (process.env.NODE_ENV !== "production") {
      void removeWorkers(serviceWorker).catch(() => {});
      return;
    }

    let checked = Date.now();
    let registration: ServiceWorkerRegistration | null = null;
    serviceWorker
      // The browser's own cache must not hide a new version.
      .register("/sw.js", { updateViaCache: "none" })
      .then((result) => {
        registration = result;
      })
      .catch((error: unknown) => {
        console.warn("The site will not open offline", error);
      });

    // Browsers look for updates on page loads, and a tab can stay open for days.
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - checked > UPDATE_EVERY_MS
      ) {
        checked = Date.now();
        registration?.update().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  return null;
}

async function removeWorkers(serviceWorker: ServiceWorkerContainer) {
  const registrations = await serviceWorker.getRegistrations();
  await Promise.all(registrations.map((item) => item.unregister()));
  for (const name of await caches.keys()) {
    if (name.startsWith("chordtune-")) {
      await caches.delete(name);
    }
  }
}

/** Asks for the band's sounds to be kept: a saved song needs them without a network. */
export function keepBandOffline() {
  globalThis.navigator?.serviceWorker?.ready
    .then((registration) => registration.active?.postMessage("keep-band"))
    .catch(() => {});
}
