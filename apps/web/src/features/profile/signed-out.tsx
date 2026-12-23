"use client";

import { useTranslations } from "next-intl";

import { PageTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { useAuthSheet } from "@/features/auth/auth-sheet";

/** What stays on a profile page when a guest closes the sign-in sheet. */
export function SignedOut({ title }: { title: string }) {
  const t = useTranslations("auth");
  const openAuth = useAuthSheet();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-5 px-4 py-6 md:px-8 md:py-8">
      <PageTitle>{title}</PageTitle>
      <p className="text-pretty text-muted-foreground">{t("signedOutHint")}</p>
      <Button size="lg" onClick={() => openAuth()}>
        {t("signIn")}
      </Button>
    </div>
  );
}
