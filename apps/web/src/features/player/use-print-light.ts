"use client";

import { useEffect } from "react";

/** On paper the song is dark on white, whatever the theme on the screen. */
export function usePrintLight() {
  useEffect(() => {
    const page = document.documentElement;
    let dark = false;
    const before = () => {
      dark = page.classList.contains("dark");
      page.classList.remove("dark");
    };
    const after = () => {
      page.classList.toggle("dark", dark);
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
}
