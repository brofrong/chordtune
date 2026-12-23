"use client";

import {
  AudioLines,
  Bookmark,
  Grid3x3,
  GuitarElectric,
  ListMusic,
} from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { AppUpdateBanner } from "@/components/app-update-banner";
import { AccountButton } from "@/features/auth/account-button";
import { LiveBadge } from "@/features/processor/live-badge";
import { Link, usePathname } from "@/i18n/navigation";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/", key: "tuner", icon: AudioLines },
  { href: "/songs", key: "songs", icon: ListMusic },
  { href: "/chords", key: "chords", icon: Grid3x3 },
  { href: "/processor", key: "processor", icon: GuitarElectric },
  { href: "/library", key: "library", icon: Bookmark },
] as const;

/** Pages of the songs tab with addresses of their own. */
const SONG_PAGES = /^\/(song|artists?|collections)(\/|$)/;

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("app");
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href ||
        pathname.startsWith(`${href}/`) ||
        (href === "/songs" && SONG_PAGES.test(pathname));

  return (
    <div className="group/shell flex min-h-dvh flex-col pt-[env(safe-area-inset-top)]">
      {/* A song has its own header on a phone and leaves nothing but itself on the screen while it plays. */}
      <header className="sticky top-0 z-30 bg-background/85 backdrop-blur-xl transition-transform duration-300 group-has-data-[player=playing]/shell:-translate-y-full max-md:group-has-data-player/shell:hidden low:group-has-data-player/shell:hidden motion-reduce:transition-none print:hidden">
        <div className="mx-auto flex h-15 max-w-6xl items-center gap-6 px-4 md:h-18 md:px-8">
          <Link href="/" className="font-bold text-xl tracking-[-0.04em]">
            {t("name")}
          </Link>
          <nav className="hidden items-center gap-1 rounded-full border border-border bg-surface p-1 md:flex">
            {TABS.map((tab) => {
              const active = isActive(tab.href);
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative rounded-full px-4 py-1.5 font-medium text-muted-foreground text-sm transition-colors hover:text-foreground",
                    active && "text-foreground",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-tab"
                      transition={spring.soft}
                      className="absolute inset-0 rounded-full bg-surface-2"
                    />
                  )}
                  <span className="relative">{t(`nav.${tab.key}`)}</span>
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {/* A song shows the guitar next to its own controls. */}
            <LiveBadge className="group-has-data-player/shell:hidden" />
            <AccountButton />
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col pb-[calc(6rem+env(safe-area-inset-bottom))] group-has-data-player/shell:pb-0 md:pb-10">
        {children}
      </main>

      <nav className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 group-has-data-player/shell:hidden md:hidden print:hidden">
        <div className="grid h-17 grid-cols-5 rounded-3xl border border-border bg-popover/85 p-1.5 shadow-lg backdrop-blur-xl">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = isActive(tab.href);
            return (
              <Link
                key={tab.key}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-[18px] font-medium text-[11px] max-[350px]:text-[10px] text-muted-foreground transition-colors",
                  active && "text-foreground",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-tab"
                    transition={spring.soft}
                    className="absolute inset-0 rounded-[18px] bg-surface-2"
                  />
                )}
                <Icon
                  className={cn("relative size-5", active && "text-chord")}
                />
                <span className="relative">{t(`nav.${tab.key}`)}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <AppUpdateBanner />
    </div>
  );
}
