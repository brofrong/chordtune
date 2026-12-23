import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ImportScreen } from "@/features/import/import-screen";
import { resolveLocale } from "@/i18n/params";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/songs/import">): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "import" });
  return { title: t("title") };
}

export default async function ImportSongPage({
  params,
}: PageProps<"/[locale]/songs/import">) {
  await resolveLocale(params);
  return (
    <Suspense>
      <ImportScreen />
    </Suspense>
  );
}
