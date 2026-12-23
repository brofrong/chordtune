import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ProcessorScreen } from "@/features/processor/processor-screen";
import { resolveLocale } from "@/i18n/params";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/processor">): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "processor" });
  return { title: t("title"), description: t("description") };
}

export default async function ProcessorPage({
  params,
}: PageProps<"/[locale]/processor">) {
  await resolveLocale(params);
  // The song and a shared tone come in the query, which a static page knows only in the browser.
  return (
    <Suspense>
      <ProcessorScreen />
    </Suspense>
  );
}
