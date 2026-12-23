"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

import { SongCard, songListClass, SongListSkeleton } from "./song-card";
import type { Catalog } from "./use-catalog";

/** The songs of a catalogue list with its empty, loading and «more» states. */
export function SongResults({
  catalog,
  ranked = false,
  ofArtist = false,
  filtered,
  onReset,
}: {
  catalog: Catalog;
  /** The order is a chart's, so places are shown. */
  ranked?: boolean;
  /** All songs are of one artist, so rows do without the name and the picture. */
  ofArtist?: boolean;
  filtered: boolean;
  onReset: () => void;
}) {
  const t = useTranslations("songs");
  const { items } = catalog;
  if (catalog.isPending) {
    return <SongListSkeleton />;
  }
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-12 text-center text-muted-foreground">
        <p>{filtered ? t("emptyFiltered") : t("empty")}</p>
        {filtered ? (
          <Button variant="outline" onClick={onReset}>
            {t("resetFilters")}
          </Button>
        ) : (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/songs/new" />}
          >
            {t("add")}
          </Button>
        )}
      </div>
    );
  }
  return (
    <>
      <ul aria-busy={catalog.isPlaceholderData} className={songListClass}>
        {items.map((item, index) => (
          <li key={item.id}>
            <SongCard
              item={item}
              rank={ranked ? index + 1 : undefined}
              ofArtist={ofArtist}
            />
          </li>
        ))}
      </ul>
      {catalog.hasNextPage && (
        <Button
          variant="secondary"
          className="mt-1 self-center px-6"
          disabled={catalog.isFetchingNextPage}
          onClick={() => void catalog.fetchNextPage()}
        >
          {t("more")}
        </Button>
      )}
    </>
  );
}
