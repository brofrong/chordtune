"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { toDb } from "./gear";
import { setMuted, startGuitar } from "./live-rig";
import { useLevels } from "./meter";
import { useLiveState } from "./use-live";

const QUIET_DB = -46;
const QUIET_FOR_MS = 7000;

/** Is the guitar too loud for the interface, or not heard at all since it was switched on. */
function useSignal(on: boolean): "clip" | "quiet" | null {
  const [signal, setSignal] = useState<"clip" | "quiet" | null>(null);
  const heard = useRef<{ since: number; ever: boolean } | null>(null);
  useLevels(({ clipped, levels }) => {
    if (!on) {
      heard.current = null;
      if (signal) setSignal(null);
      return;
    }
    const now = performance.now();
    heard.current ??= { since: now, ever: false };
    if (toDb(levels.input) > QUIET_DB) heard.current.ever = true;
    const next = clipped
      ? "clip"
      : !heard.current.ever && now - heard.current.since > QUIET_FOR_MS
        ? "quiet"
        : null;
    if (next !== signal) setSignal(next);
  });
  return signal;
}

/** One line about what is wrong and what to do, the most important first; usually nothing. */
export function Notice() {
  const t = useTranslations("processor");
  const { input, error, muted, calibrating, phrase, device } = useLiveState();
  const signal = useSignal(input === "on" && !calibrating && !phrase);

  const again = { label: t("tryAgain"), act: () => void startGuitar() };
  const unmute = { label: t("unmute"), act: () => setMuted(false) };
  const notice =
    input === "error"
      ? { text: t(`errors.${error ?? "unknown"}`), bad: true, action: again }
      : input === "lost"
        ? { text: t("lost", { name: device?.label ?? "" }), bad: true }
        : phrase
          ? null
          : muted === "speakers" || muted === "headphones-out"
            ? { text: t(`muted.${muted}`), action: unmute }
            : muted === "howl"
              ? { text: t("muted.howl"), bad: true, action: unmute }
              : signal === "clip"
                ? { text: t("clipping"), bad: true }
                : signal === "quiet"
                  ? { text: t("quiet") }
                  : null;

  return (
    <div aria-live="polite" className={cn(!notice && "hidden")}>
      {notice && (
        <div className="flex flex-col gap-3 rounded-3xl border border-border bg-surface py-3 pr-3 pl-4 text-sm sm:flex-row sm:items-center">
          <span className="flex flex-1 items-center gap-3">
            <TriangleAlert
              className={cn(
                "size-5 shrink-0",
                notice.bad ? "text-destructive" : "text-tune-near",
              )}
            />
            <span className="text-pretty">{notice.text}</span>
          </span>
          {"action" in notice && notice.action && (
            <Button
              variant="secondary"
              className="shrink-0 self-end sm:self-auto"
              onClick={notice.action.act}
            >
              {notice.action.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
