import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ArtistsBrowser } from "@/features/artist/artists-browser";
import { resolveLocale } from "@/i18n/params";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/artists">): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "artists" });
  return { title: t("title") };
}

export default async function ArtistsPage({
  params,
}: PageProps<"/[locale]/artists">) {
  await resolveLocale(params);
  return <ArtistsBrowser />;
}
