"use client";

import { RefreshCw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";

import { Button, buttonVariants } from "@/components/ui/button";
import { spring } from "@/lib/motion";
import { useAppUpdate } from "@/lib/use-app-update";

const RELEASES_URL = "https://github.com/brofrong/chordtune/releases/latest";

/** Offers a downloaded live update, or a new APK when the native shell is too old for the server. */
export function AppUpdateBanner() {
  const t = useTranslations("update");
  const { state, restart, dismiss } = useAppUpdate();

  return (
    <AnimatePresence>
      {state !== "idle" && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={spring.pop}
          className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-wrap items-center gap-x-2 gap-y-3 rounded-2xl border border-border bg-popover p-3 shadow-lg md:bottom-6"
        >
          <span className="flex min-w-48 flex-1 items-center gap-3 font-medium text-sm">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-tile-1 text-on-pastel">
              <RefreshCw className="size-5" />
            </span>
            {state === "ready" ? t("ready") : t("nativeTitle")}
          </span>
          <span className="ml-auto flex gap-1">
            <Button variant="ghost" size="sm" onClick={dismiss}>
              {t("later")}
            </Button>
            {state === "ready" ? (
              <Button size="sm" onClick={restart}>
                {t("restart")}
              </Button>
            ) : (
              // A plain link: Capacitor opens other hosts in the system browser.
              <a
                href={RELEASES_URL}
                onClick={dismiss}
                className={buttonVariants({ size: "sm" })}
              >
                {t("download")}
              </a>
            )}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
