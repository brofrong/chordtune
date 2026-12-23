"use client";

import { GuitarElectric, Loader2, Volume2, VolumeX } from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { setMuted, startGuitar, stopGuitar } from "./live-rig";
import { isLive } from "./live-state";
import { useLiveState } from "./use-live";

/** The one switch that matters: is the guitar on. */
export function GuitarSwitch({ className }: { className?: string }) {
  const t = useTranslations("processor");
  const state = useLiveState();
  const { input, device, channel, channels, latency, muted } = state;
  const on = isLive(state);
  const starting = input === "starting";
  const details = [
    device?.label.replace(/\s*\([\da-f]{4}:[\da-f]{4}\)$/i, ""),
    channels > 1 && t("socketN", { n: channel + 1 }),
    latency && t("latency", { ms: Math.round(latency.total) }),
  ].filter(Boolean);
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-busy={starting}
        onClick={() => (on || starting ? stopGuitar() : void startGuitar())}
        className={cn(
          "flex h-14 min-w-0 flex-1 items-center gap-2.5 md:h-16 md:gap-3.5 rounded-full p-2 text-left outline-none transition-colors duration-200 focus-visible:ring-3 focus-visible:ring-ring",
          on
            ? "bg-primary text-primary-foreground"
            : "bg-surface-2 text-foreground hover:bg-[color-mix(in_oklab,var(--surface-2),var(--foreground)_6%)]",
          // The knob slides over to the other end, as on any switch.
          on && "flex-row-reverse pl-5 md:pl-6",
          !on && "pr-3 md:pr-6",
        )}
      >
        <motion.span
          layout
          transition={spring.soft}
          className={cn(
            "grid size-10 shrink-0 md:size-12 place-items-center rounded-full",
            on
              ? "bg-primary-foreground text-primary"
              : "bg-primary text-primary-foreground",
          )}
        >
          {starting ? (
            <Loader2 className="size-6 animate-spin" />
          ) : (
            <GuitarElectric className="size-6" />
          )}
        </motion.span>
        <span className="min-w-0 flex-1">
          {!on && !starting && input !== "lost" && (
            <span
              aria-hidden
              className="block truncate font-semibold text-[15px] leading-tight min-[385px]:hidden"
            >
              {t("guitarOffShort")}
            </span>
          )}
          <span
            className={cn(
              "block truncate font-semibold text-[15px] leading-tight md:text-[17px]",
              !on && !starting && input !== "lost" && "max-[384px]:sr-only",
            )}
          >
            {t(
              starting
                ? "starting"
                : input === "lost"
                  ? "lostTitle"
                  : on
                    ? muted
                      ? "guitarMuted"
                      : "guitarOn"
                    : "guitarOff",
            )}
          </span>
          {input === "on" && (
            <span className="block truncate text-xs tabular-nums opacity-75 md:text-[13px]">
              {details.join(" · ")}
            </span>
          )}
          {starting && (
            <span className="block truncate text-xs opacity-75 md:text-[13px]">
              {t("allowMic")}
            </span>
          )}
        </span>
      </button>
      {input === "on" && (
        <Button
          variant="secondary"
          aria-pressed={Boolean(muted)}
          aria-label={t(muted ? "unmute" : "mute")}
          title={t(muted ? "unmute" : "mute")}
          onClick={() => setMuted(!muted)}
          className="size-14 md:size-16 [&_svg:not([class*='size-'])]:size-6"
        >
          {muted ? <VolumeX className="text-destructive" /> : <Volume2 />}
        </Button>
      )}
    </div>
  );
}
