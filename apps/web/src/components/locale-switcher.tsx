"use client";

import { useLocale, useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
import { type Locale, routing } from "@/i18n/routing";
import { rememberLocale } from "@/lib/locale-preference";
import { cn } from "@/lib/utils";

const NAMES: Record<Locale, string> = { ru: "Русский", en: "English" };

export function LocaleSwitcher({ className }: { className?: string }) {
  const t = useTranslations("app");
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <nav
      aria-label={t("language")}
      className={cn(
        "flex w-fit gap-0.5 rounded-full border border-border bg-surface p-1",
        className,
      )}
    >
      {routing.locales.map((item) => (
        <Link
          key={item}
          href={pathname}
          locale={item}
          lang={item}
          aria-current={item === locale ? "true" : undefined}
          onClick={() => rememberLocale(item)}
          className={cn(
            "flex min-h-9 flex-1 items-center justify-center rounded-full px-4 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring",
            item === locale && "bg-surface-2 text-foreground",
          )}
        >
          {NAMES[item]}
        </Link>
      ))}
    </nav>
  );
}
