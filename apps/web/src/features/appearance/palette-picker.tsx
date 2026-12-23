"use client";

import type { Palette } from "@chordtune/api";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

import { PALETTES } from "./palette";
import { usePalette } from "./use-palette";

/**
 * Every colour scheme as a small picture of the site in it: five in a row, or two over three on a
 * phone, so none is left alone on the last line.
 */
export function PalettePicker() {
  const t = useTranslations("app.palette");
  const [palette, setPalette] = usePalette();
  return (
    <fieldset className="grid min-w-0 grid-cols-6 gap-2.5 sm:grid-cols-5 md:gap-3">
      <legend className="sr-only">{t("title")}</legend>
      {PALETTES.map((id, index) => {
        const active = palette === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => void setPalette(id)}
            className={cn(
              "relative flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-1.5 text-left transition-colors hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-ring focus-visible:outline-offset-2 sm:col-span-1 md:p-2",
              index < 2 ? "col-span-3" : "col-span-2",
              active && "border-chord ring-1 ring-chord",
            )}
          >
            <span
              aria-hidden
              className="grid w-full grid-cols-2 overflow-hidden rounded-xl"
            >
              <Sample palette={id} mode="dark" />
              <Sample palette={id} mode="light" />
            </span>
            <span className="px-1 pb-1 font-medium text-[13px] leading-tight lg:text-sm">
              {t(id)}
            </span>
            {active && (
              <span className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground">
                <Check className="size-3.5" strokeWidth={3} />
              </span>
            )}
          </button>
        );
      })}
    </fieldset>
  );
}

function Sample({
  palette,
  mode,
}: {
  palette: Palette;
  mode: "dark" | "light";
}) {
  return (
    <span
      data-palette={palette}
      className={cn(mode, "flex flex-col gap-1.5 bg-background p-2 md:p-3")}
    >
      <span className="h-1.5 w-4/5 rounded-full bg-foreground" />
      <span className="h-1.5 w-1/2 rounded-full bg-chord" />
      <span className="mt-1 h-4 rounded-full bg-primary md:h-5" />
      <span className="grid grid-cols-3 gap-1">
        <span className="aspect-square rounded-[30%] bg-tile-1" />
        <span className="aspect-square rounded-[30%] bg-tile-2" />
        <span className="aspect-square rounded-[30%] bg-tile-3" />
      </span>
    </span>
  );
}

/** The same choice as a row of dots, for the header menu. */
export function PaletteDots() {
  const t = useTranslations("app.palette");
  const [palette, setPalette] = usePalette();
  return (
    <fieldset className="flex justify-between gap-1">
      <legend className="sr-only">{t("title")}</legend>
      {PALETTES.map((id) => (
        <button
          key={id}
          type="button"
          data-palette={id}
          aria-label={t(id)}
          title={t(id)}
          aria-pressed={palette === id}
          onClick={() => void setPalette(id)}
          className="dark grid size-9 place-items-center rounded-full border border-border bg-background outline-none focus-visible:ring-3 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-chord"
        >
          <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
            {palette === id && <Check className="size-3.5" strokeWidth={3} />}
          </span>
        </button>
      ))}
    </fieldset>
  );
}
