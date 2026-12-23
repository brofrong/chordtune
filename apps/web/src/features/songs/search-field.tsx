"use client";

import { Search } from "lucide-react";

import { cn } from "@/lib/utils";

export function SearchField({
  label,
  value,
  onChange,
  className,
}: {
  /** Shown inside the empty field and read out as its name. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex h-13 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-full border border-border bg-surface px-4.5 text-muted-foreground transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 md:h-14 md:px-5",
        className,
      )}
    >
      <Search className="size-5 shrink-0" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        className="h-full min-w-0 flex-1 text-ellipsis bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:opacity-60 [&::-webkit-search-cancel-button]:grayscale"
      />
    </label>
  );
}
