import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { LabScreen } from "@/features/lab/lab-screen";
import { resolveLocale } from "@/i18n/params";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/lab">): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "lab" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** Prototypes for the song page; nothing links here. */
export default async function LabPage({ params }: PageProps<"/[locale]/lab">) {
  await resolveLocale(params);
  return <LabScreen />;
}
