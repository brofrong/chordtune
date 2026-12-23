"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { Segmented } from "@/components/ui/segmented";

const THEMES = [
  { id: "system", icon: Monitor },
  { id: "dark", icon: Moon },
  { id: "light", icon: Sun },
] as const;

const subscribe = () => () => {};

/** The theme is only known on the client; nothing is marked until then to avoid a mismatch. */
function useMounted() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/** System / dark / light. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const t = useTranslations("app.theme");
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  return (
    <Segmented
      label={t("title")}
      options={THEMES.map((item) => ({ ...item, label: t(item.id) }))}
      value={
        mounted ? (THEMES.find((item) => item.id === theme)?.id ?? null) : null
      }
      onChange={setTheme}
      className={className}
    />
  );
}
