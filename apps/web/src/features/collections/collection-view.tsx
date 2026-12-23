"use client";

import { useTranslations } from "next-intl";

import { BackButton } from "@/components/back-button";
import { PageTitle } from "@/components/headings";
import { Segmented } from "@/components/ui/segmented";
import { type Filter, SongFilters } from "@/features/songs/song-filters";
import { SongResults } from "@/features/songs/song-results";
import { type CollectionId, useCatalog } from "@/features/songs/use-catalog";
import { useKept } from "@/features/songs/use-kept";
import { useOnline } from "@/lib/network";

import { isEditorial } from "./ids";

const CHARTS = ["all", "new", "title"] as const;

export function CollectionView({ id }: { id: CollectionId }) {
  const t = useTranslations("collections");
  const online = useOnline();
  const [chart, setChart] = useKept<(typeof CHARTS)[number]>(
    `collection:${id}:chart`,
    "all",
  );
  const [filters, setFilters] = useKept<Filter[]>(
    `collection:${id}:filters`,
    [],
  );
  const catalog = useCatalog({
    q: "",
    chart,
    filters,
    within: { collection: id },
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-3 pb-6 md:gap-8 md:px-8 md:pt-6">
      <BackButton label={t("back")} fallback="/songs" />
      <header className="flex flex-col gap-2">
        <PageTitle>{t(`name.${id}`)}</PageTitle>
        {isEditorial(id) && (
          <p className="text-muted-foreground">{t(`about.${id}`)}</p>
        )}
      </header>
      {!online && catalog.items.length === 0 ? (
        <p className="text-muted-foreground">{t("noNetwork")}</p>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <Segmented
              label={t("order")}
              options={CHARTS.map((order) => ({
                id: order,
                label: t(`orders.${order}`),
              }))}
              value={chart}
              onChange={setChart}
              className="max-md:w-full"
            />
            <SongFilters value={filters} onChange={setFilters} />
          </div>
          <SongResults
            catalog={catalog}
            filtered={filters.length > 0}
            onReset={() => setFilters([])}
          />
        </section>
      )}
    </div>
  );
}
