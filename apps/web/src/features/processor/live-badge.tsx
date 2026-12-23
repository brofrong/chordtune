"use client";

import { GuitarElectric } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

import { isLive } from "./live-state";
import { useLiveState } from "./use-live";

/** A small sign on every page that the guitar is still on; leads to where it is switched off. */
export function LiveBadge({ className }: { className?: string }) {
  const t = useTranslations("processor");
  const state = useLiveState();
  const pathname = usePathname();
  if (!isLive(state) || pathname === "/processor") return null;
  return (
    <Link
      href="/processor"
      className={cn(
        "flex h-9 items-center gap-2 rounded-full bg-primary pr-3.5 pl-3 font-medium text-primary-foreground text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring",
        className,
      )}
    >
      <span className="relative">
        <GuitarElectric className="size-4" />
        {!state.muted && (
          <span className="absolute -top-0.5 -right-1 size-2 rounded-full border border-primary bg-led" />
        )}
      </span>
      {t(state.muted ? "badgeMuted" : "badgeOn")}
    </Link>
  );
}
