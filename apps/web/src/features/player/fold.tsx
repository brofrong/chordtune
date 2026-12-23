"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

/** A row of the menu that opens in place: what is seldom needed takes one line until then. */
export function Fold({
  label,
  note,
  children,
}: {
  label: string;
  /** What is worth knowing without opening it. */
  note?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 items-center gap-3 rounded-xl pr-3.5 pl-3 text-left outline-none transition-colors hover:bg-surface-2/50 focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="shrink-0">{label}</span>
        <span className="min-w-0 flex-1 truncate text-right text-muted-foreground">
          {!open && note}
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div id={id} className="mb-1 flex flex-col rounded-xl bg-surface-2/40">
          {children}
        </div>
      )}
    </>
  );
}
