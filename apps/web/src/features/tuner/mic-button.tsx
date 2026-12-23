"use client";

import { Loader2, Mic, Square } from "lucide-react";
import {
  motion,
  type MotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

import type { TunerStatus } from "./use-tuner-session";

export function MicButton({
  status,
  level,
  onStart,
  onStop,
}: {
  status: TunerStatus;
  level: MotionValue<number>;
  onStart: () => void;
  onStop: () => void;
}) {
  const t = useTranslations("tuner");
  const reduced = useReducedMotion();
  const pulse = useTransform(level, [0, 1], [1, reduced ? 1 : 1.45]);

  if (status === "listening") {
    return (
      <Button
        variant="secondary"
        size="lg"
        aria-label={t("stop")}
        title={t("stop")}
        onClick={onStop}
        className="gap-3 pl-3"
      >
        <span className="relative grid size-7 place-items-center">
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full bg-primary/35"
            style={{ scale: pulse }}
          />
          <span className="relative grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
            <Mic />
          </span>
        </span>
        {t("listening")}
        <Square className="size-3 fill-current text-muted-foreground" />
      </Button>
    );
  }

  return (
    <Button size="lg" onClick={onStart} disabled={status === "starting"}>
      {status === "starting" ? (
        <Loader2 className="size-5 animate-spin" />
      ) : (
        <Mic className="size-5" />
      )}
      {t("start")}
    </Button>
  );
}
