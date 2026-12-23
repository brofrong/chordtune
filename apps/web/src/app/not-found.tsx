"use client";

import { GeistSans } from "geist/font/sans";
import { hasLocale } from "next-intl";
import { ThemeProvider } from "next-themes";
import { useEffect, useSyncExternalStore } from "react";

import { PageTitle } from "@/components/headings";
import { buttonVariants } from "@/components/ui/button";
import {
  PALETTE_KEY,
  PALETTE_SCRIPT,
  PALETTES,
  restorePalette,
} from "@/features/appearance/palette";
import { type Locale, routing } from "@/i18n/routing";
import { preferredLocale } from "@/lib/locale-preference";
import { cn } from "@/lib/utils";

// Written here, not in the messages: this page is outside the intl provider, and it is sent along
// with every other page of the site, so it has to stay small.
const TEXT: Record<
  Locale,
  { title: string; text: string; songs: string; tuner: string }
> = {
  ru: {
    title: "Здесь тихо",
    text: "Такой страницы нет. Возможно, она переехала или в ссылке опечатка.",
    songs: "К песням",
    tuner: "Открыть тюнер",
  },
  en: {
    title: "It's quiet here",
    text: "There is no such page. It may have moved, or the link has a typo.",
    songs: "Go to songs",
    tuner: "Open the tuner",
  },
};

const subscribe = () => () => {};

function currentLocale(): Locale {
  const locale = window.location.pathname.split("/")[1];
  return hasLocale(routing.locales, locale) ? locale : preferredLocale();
}

/** Brings its own document: `<html>` belongs to `[locale]/layout.tsx`, which is not around here. */
export default function NotFound() {
  const locale = useSyncExternalStore(
    subscribe,
    currentLocale,
    () => routing.defaultLocale,
  );
  const t = TEXT[locale];

  // The script below only runs in server-rendered HTML; a page that calls `notFound()` renders
  // this one in the browser.
  useEffect(() => restorePalette(PALETTE_KEY, PALETTES), []);

  return (
    <html lang={locale} className={GeistSans.variable} suppressHydrationWarning>
      <body>
        <title>{`${t.title} · ChordTune`}</title>
        <script
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: PALETTE_SCRIPT }}
        />
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 pt-[env(safe-area-inset-top)] md:px-8">
            {/* Plain links: the way out of this document is a full page load. */}
            <header className="flex h-15 items-center md:h-18">
              <a
                href={`/${locale}`}
                className="font-bold text-xl tracking-[-0.04em]"
              >
                ChordTune
              </a>
            </header>
            <main className="flex flex-1 flex-col items-center justify-center gap-4 pb-24 text-center">
              <p className="rounded-full bg-tile-1 px-3.5 py-1 font-semibold text-on-pastel text-sm tabular-nums">
                404
              </p>
              <PageTitle>{t.title}</PageTitle>
              <p className="max-w-sm text-pretty text-muted-foreground">
                {t.text}
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <a
                  href={`/${locale}/songs`}
                  className={cn(buttonVariants({ size: "lg" }))}
                >
                  {t.songs}
                </a>
                <a
                  href={`/${locale}`}
                  className={cn(
                    buttonVariants({ size: "lg", variant: "secondary" }),
                  )}
                >
                  {t.tuner}
                </a>
              </div>
            </main>
          </div>
        </ThemeProvider>
      </body>
    </html>
  );
}
