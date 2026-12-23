import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { CollectionView } from "@/features/collections/collection-view";
import { COLLECTIONS } from "@/features/collections/ids";
import { resolveLocale } from "@/i18n/params";

export function generateStaticParams() {
  return COLLECTIONS.map((id) => ({ id }));
}

async function resolveCollection(
  params: PageProps<"/[locale]/collections/[id]">["params"],
) {
  const { id } = await params;
  const known = COLLECTIONS.find((item) => item === id);
  if (!known) {
    notFound();
  }
  return known;
}

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/collections/[id]">): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const id = await resolveCollection(params);
  const t = await getTranslations({ locale, namespace: "collections" });
  return { title: t(`name.${id}`) };
}

export default async function CollectionPage({
  params,
}: PageProps<"/[locale]/collections/[id]">) {
  await resolveLocale(params);
  const id = await resolveCollection(params);
  return <CollectionView key={id} id={id} />;
}
