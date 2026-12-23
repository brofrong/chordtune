"use client";

import type { Palette } from "@chordtune/api";
import { useTranslations } from "next-intl";
import { useCallback, useSyncExternalStore } from "react";

import { useToast } from "@/components/toast";
import { useSession } from "@/features/auth/use-session";
import { authClient } from "@/lib/auth-client";

import {
  DEFAULT_PALETTE,
  isPalette,
  PALETTE_KEY,
  PALETTES,
  restorePalette,
} from "./palette";
import { createPaletteSaver } from "./palette-saver";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

/** `<html data-palette>` is the source of truth: the inline script sets it before React starts. */
function current(): Palette {
  const value = document.documentElement.dataset.palette;
  return isPalette(value) ? value : DEFAULT_PALETTE;
}

/** Shows a scheme and remembers it on this device. */
export function applyPalette(palette: Palette) {
  document.documentElement.dataset.palette = palette;
  safeStorage.setItem(PALETTE_KEY, palette);
  notify();
}

/** Puts the remembered scheme back on an `<html>` that React has just created. */
export function reapplyPalette() {
  restorePalette(PALETTE_KEY, PALETTES);
  notify();
}

/** Storage can be unavailable in private mode; the page then keeps the scheme until it closes. */
const safeStorage = {
  getItem(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // see above
    }
  },
  removeItem(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      // see above
    }
  },
};

export const paletteSaver = createPaletteSaver({
  current,
  send: async (palette) => {
    try {
      return !(await authClient.updateUser({ palette })).error;
    } catch {
      return false;
    }
  },
  storage: safeStorage,
});

/** The scheme on screen, or null while prerendering, when it is not known yet. */
export function useCurrentPalette(): Palette | null {
  return useSyncExternalStore<Palette | null>(subscribe, current, () => null);
}

/** The current scheme and a setter that also saves it to the account of a signed-in user. */
export function usePalette() {
  const t = useTranslations("app.palette");
  const toast = useToast();
  const userId = useSession().data?.user.id;
  const palette = useCurrentPalette();

  const setPalette = useCallback(
    async (next: Palette) => {
      applyPalette(next);
      if (userId && !(await paletteSaver.save(userId))) {
        toast(t("notSaved"), "error");
      }
    },
    [userId, t, toast],
  );

  return [palette, setPalette] as const;
}
