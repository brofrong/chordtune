"use client";

import { AlignLeft, Guitar, ListMusic } from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { PlayerView } from "./views";

const ICONS = { text: AlignLeft, tabs: ListMusic, neck: Guitar };

/** «Текст | Табы | Гриф»; on a phone they are icons in the song's header. */
export function ViewSwitch({
  views,
  value,
  onChange,
  className,
}: {
  views: readonly PlayerView[];
  value: PlayerView;
  onChange: (view: PlayerView) => void;
  className?: string;
}) {
  const t = useTranslations("player");
  const id = useId();
  return (
    <fieldset
      className={cn(
        "flex shrink-0 rounded-full bg-surface-2/60 p-0.5",
        className,
      )}
    >
      <legend className="sr-only">{t("view")}</legend>
      {views.map((view) => {
        const Icon = ICONS[view];
        const active = view === value;
        return (
          <button
            key={view}
            type="button"
            aria-pressed={active}
            aria-label={t(`views.${view}`)}
            onClick={() => onChange(view)}
            className={cn(
              "relative flex h-10 w-11 items-center justify-center rounded-full font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring md:w-auto md:px-3.5",
              active && "text-foreground",
            )}
          >
            {active && (
              <motion.span
                layoutId={id}
                transition={spring.soft}
                className="absolute inset-0 rounded-full bg-surface-2"
              />
            )}
            <Icon aria-hidden className="relative size-4.5 md:hidden" />
            <span className="relative max-md:hidden">{t(`views.${view}`)}</span>
          </button>
        );
      })}
    </fieldset>
  );
}
