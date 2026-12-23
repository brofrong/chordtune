import { UserRound } from "lucide-react";

import { initials } from "@/features/songs/cover";
import { cn } from "@/lib/utils";

export function Avatar({
  name,
  image,
  className,
}: {
  name: string;
  image: string | null | undefined;
  className?: string;
}) {
  if (image) {
    // Provider avatars come from many hosts; next/image would need each one configured.
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={image}
        alt=""
        className={cn("shrink-0 rounded-full object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold tracking-tight",
        className,
      )}
    >
      {initials(name) || <UserRound className="size-1/2" />}
    </span>
  );
}
