"use client";

import { Check, Globe, LoaderCircle, LockKeyhole } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { Popover, PopoverContent } from "@/components/ui/popover";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

export type SaveState = "idle" | "saving" | "saved";

export type Visibility = "draft" | "published";

const CHOICES = [
  { id: "draft", icon: LockKeyhole },
  { id: "published", icon: Globe },
] as const;

/**
 * «Сохранить» → who will see it → spinner → check mark, resizing smoothly between them.
 * The choice is the last tap: there is nothing to confirm after it.
 */
export function SaveButton({
  state,
  visibility,
  asking,
  onAskingChange,
  onClick,
  onSave,
}: {
  state: SaveState;
  /** Who sees the song now, or most likely should. */
  visibility: Visibility;
  asking: boolean;
  onAskingChange: (asking: boolean) => void;
  onClick: () => void;
  onSave: (visibility: Visibility) => void;
}) {
  const t = useTranslations("editor");
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <motion.button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={asking}
        type="button"
        layout
        transition={spring.soft}
        whileTap={{ scale: 0.95 }}
        disabled={state !== "idle"}
        onClick={onClick}
        className="flex h-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary px-4 font-semibold text-primary-foreground text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring md:h-11 md:px-6"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={state}
            initial={{ opacity: 0, y: 12, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.8 }}
            transition={spring.pop}
            className="flex items-center gap-1.5"
          >
            {state === "idle" && t("save")}
            {state === "saving" && (
              <LoaderCircle
                className="size-4 animate-spin"
                aria-label={t("saving")}
              />
            )}
            {state === "saved" && (
              <>
                <Check className="size-4" />
                {t("savedShort")}
              </>
            )}
          </motion.span>
        </AnimatePresence>
      </motion.button>
      <Popover open={asking} onOpenChange={onAskingChange}>
        <PopoverContent
          anchor={button}
          align="end"
          sideOffset={8}
          aria-label={t("visibility.label")}
          className="w-60 gap-0.5 p-1.5"
        >
          {CHOICES.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={visibility === id || undefined}
              onClick={() => onSave(id)}
              className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-left font-medium text-base outline-none hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring aria-[current]:bg-surface-2/70"
            >
              <Icon
                aria-hidden
                className={cn(
                  "size-4.5 shrink-0",
                  visibility === id ? "text-chord" : "text-muted-foreground",
                )}
              />
              {t(`visibility.${id}`)}
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </>
  );
}
