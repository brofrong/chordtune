import { cn } from "@/lib/utils";

/** A flat button of a tool strip; `label` is its name for the hint and for screen readers. */
export function ToolButton({
  label,
  hint,
  active,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"button">, "type"> & {
  label: string;
  /** The key that does the same. */
  hint?: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint ? `${label} · ${hint}` : label}
      aria-pressed={active}
      // The bar under the cursor keeps the keyboard.
      onMouseDown={(event) => event.preventDefault()}
      className={cn(
        "flex h-11 min-w-9.5 shrink-0 items-center justify-center gap-1.5 rounded-xl px-1.5 font-medium text-foreground/85 text-sm outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 md:h-9 md:min-w-9 [&_svg]:size-4.5",
        active && "bg-surface-2 text-chord",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export const ToolGap = () => (
  <span aria-hidden className="mx-0.5 h-5 md:mx-1 w-px shrink-0 bg-border" />
);
