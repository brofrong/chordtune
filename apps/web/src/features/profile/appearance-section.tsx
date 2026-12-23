"use client";

import { useTranslations } from "next-intl";

import { LocaleSwitcher } from "@/components/locale-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { PalettePicker } from "@/features/appearance/palette-picker";
import { cn } from "@/lib/utils";

import { CARD, Section } from "./section";

/** Colour scheme, theme and language, on one's own profile. */
export function AppearanceSection() {
  const t = useTranslations("profile");
  const tApp = useTranslations("app");
  return (
    <Section title={t("appearance")}>
      <p className="-mt-2 mb-1 max-w-3xl text-pretty text-muted-foreground text-sm">
        {t("appearanceHint")}
      </p>
      <PalettePicker />
      <div
        className={cn(
          CARD,
          "grid divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0",
        )}
      >
        <Setting label={tApp("theme.title")}>
          <ThemeSwitcher className="bg-background" />
        </Setting>
        <Setting label={tApp("language")}>
          <LocaleSwitcher className="bg-background" />
        </Setting>
      </div>
    </Section>
  );
}

function Setting({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 pr-2.5 pl-4">
      {/* The switch itself carries the same name for screen readers. */}
      <span aria-hidden className="font-medium text-sm">
        {label}
      </span>
      {children}
    </div>
  );
}
