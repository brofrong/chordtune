"use client";

import { useTranslations } from "next-intl";

import { SectionTitle } from "@/components/headings";
import { Segmented } from "@/components/ui/segmented";
import { SearchField } from "@/features/songs/search-field";
import { SongCard, songListClass } from "@/features/songs/song-card";
import { type Filter, SongFilters } from "@/features/songs/song-filters";
import { SongResults } from "@/features/songs/song-results";
import { useCatalog } from "@/features/songs/use-catalog";
import { useKept } from "@/features/songs/use-kept";

import type { ArtistPage } from "./artist-view";

const CHARTS = ["all", "new", "title"] as const;
/** Fewer songs are all in sight: nothing to search or sort. */
const MIN_FOR_SEARCH = 8;

/** The artist's songs here, with a search and an order once there are many. */
export function ArtistSongs({ artist }: { artist: ArtistPage }) {
  const t = useTranslations("artist");
  const key = `artist:${artist.id}`;
  const [q, setQ] = useKept(`${key}:q`, "");
  const [chart, setChart] = useKept<(typeof CHARTS)[number]>(
    `${key}:chart`,
    "all",
  );
  const [filters, setFilters] = useKept<Filter[]>(`${key}:filters`, []);
  const catalog = useCatalog({
    q,
    chart,
    filters,
    within: { artistId: artist.id },
  });
  const many = artist.songCount >= MIN_FOR_SEARCH;
  const untouched = q === "" && chart === "all" && filters.length === 0;

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle className={many ? "sr-only" : undefined}>
        {t("songs")}
      </SectionTitle>
      {many && (
        <>
          <SearchField label={t("search")} value={q} onChange={setQ} />
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            {!catalog.searching && (
              <Segmented
                label={t("order")}
                options={CHARTS.map((id) => ({ id, label: t(`orders.${id}`) }))}
                value={chart}
                onChange={setChart}
                className="max-md:w-full"
              />
            )}
            <SongFilters value={filters} onChange={setFilters} />
          </div>
        </>
      )}
      {artist.songCount === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : catalog.items.length === 0 &&
        untouched &&
        (catalog.isPending || catalog.isError) ? (
        // What came with the page, until the list itself is loaded.
        <ul className={songListClass}>
          {artist.top.map((item) => (
            <li key={item.id}>
              <SongCard item={item} ofArtist />
            </li>
          ))}
        </ul>
      ) : (
        <SongResults
          catalog={catalog}
          ofArtist
          filtered={filters.length > 0}
          onReset={() => setFilters([])}
        />
      )}
    </section>
  );
}
