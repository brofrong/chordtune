"use client";

import { useTheme } from "next-themes";
import { useEffect, useLayoutEffect } from "react";

import { useSession } from "@/features/auth/use-session";

import { isPalette } from "./palette";
import {
  applyPalette,
  paletteSaver,
  reapplyPalette,
  useCurrentPalette,
} from "./use-palette";

/** Brings the account's colour scheme to this device and tints the browser bars to match. */
export function PaletteSync() {
  const user = useSession().data?.user;
  const userId = user?.id;
  const saved = user?.palette;
  const palette = useCurrentPalette();
  const { resolvedTheme } = useTheme();

  // Coming from `/` or switching the language makes a new <html>, where the inline script
  // doesn't run.
  useLayoutEffect(reapplyPalette, []);

  useEffect(() => {
    if (!userId) {
      return;
    }
    if (paletteSaver.isUnsynced(userId)) {
      void paletteSaver.save(userId);
    } else if (isPalette(saved)) {
      applyPalette(saved);
    }
  }, [userId, saved]);

  useEffect(() => {
    const tint = () => {
      const color = getComputedStyle(document.body).backgroundColor;
      for (const meta of document.querySelectorAll<HTMLMetaElement>(
        'meta[name="theme-color"]',
      )) {
        if (meta.content !== color) {
          meta.content = color;
        }
      }
    };
    // Next frame: next-themes puts its class on <html> after this effect.
    const frame = requestAnimationFrame(tint);
    // Next writes the page's own colours back on every navigation.
    const observer = new MutationObserver(tint);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      attributeFilter: ["content"],
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [palette, resolvedTheme]);

  return null;
}
