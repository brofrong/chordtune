"use client";

import { motion } from "motion/react";
import { useId } from "react";

import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** A pill of a few choices with a highlight that slides to the chosen one. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly {
    id: T;
    /** Its text, or its accessible name when there is an icon. */
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
  }[];
  /** Null while the choice is not known yet. */
  value: T | null;
  onChange: (value: T) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <fieldset
      className={cn(
        "flex w-fit min-w-0 max-w-full gap-0.5 rounded-full border border-border bg-surface p-1",
        className,
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map(({ id: option, label: text, icon: Icon }) => {
        const active = value === option;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            aria-label={Icon && text}
            title={Icon && text}
            onClick={() => onChange(option)}
            className={cn(
              "relative flex min-h-9 min-w-0 flex-auto items-center justify-center rounded-full px-4 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring",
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
            {Icon ? (
              <Icon className="relative size-4" />
            ) : (
              <span className="relative truncate">{text}</span>
            )}
          </button>
        );
      })}
    </fieldset>
  );
}
