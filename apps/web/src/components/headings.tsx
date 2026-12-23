import { cn } from "@/lib/utils";

/** The name of a screen. */
export function PageTitle({
  className,
  children,
  ...props
}: React.ComponentProps<"h1">) {
  return (
    <h1
      className={cn(
        "text-balance font-semibold text-4xl leading-[1.05] tracking-[-0.045em] md:text-5xl",
        className,
      )}
      {...props}
    >
      {children}
    </h1>
  );
}

/** A block's heading, with an optional quiet note on the right (a count, a hint). */
export function SectionTitle({
  note,
  className,
  children,
  ...props
}: React.ComponentProps<"h2"> & { note?: React.ReactNode }) {
  return (
    <h2
      className={cn(
        "flex items-baseline justify-between gap-3 font-semibold text-lg tracking-tight",
        className,
      )}
      {...props}
    >
      <span>{children}</span>
      {note != null && (
        <span className="font-normal text-muted-foreground text-sm tracking-normal">
          {note}
        </span>
      )}
    </h2>
  );
}
