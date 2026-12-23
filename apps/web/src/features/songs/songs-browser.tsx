"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { useTranslations } from "next-intl";

import { PageTitle, SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { artistHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { useOnline } from "@/lib/network";
import { useTRPC } from "@/lib/trpc";

import { CreateSongMenu } from "./create-song-menu";
import { DeviceSongs } from "./device-songs";
import { RecentSongs } from "./recent-songs";
import { SearchField } from "./search-field";
import { ArtistShelf, CollectionShelf, shelfClass } from "./shelves";
import { ArtistCover } from "./song-card";
import { type Filter, SongFilters } from "./song-filters";
import { SongResults } from "./song-results";
import { useCatalog } from "./use-catalog";
import { useKept } from "./use-kept";

const CHARTS = ["week", "all", "new"] as const;

export function SongsBrowser() {
  const t = useTranslations("songs");
  const trpc = useTRPC();
  const online = useOnline();
  const [q, setQ] = useKept("songs:q", "");
  const [chart, setChart] = useKept<(typeof CHARTS)[number]>(
    "songs:chart",
    "week",
  );
  const [filters, setFilters] = useKept<Filter[]>("songs:filters", []);
  const catalog = useCatalog({ q, chart, filters });
  const { searching, chords } = catalog;

  const artists = useQuery({
    ...trpc.artists.search.queryOptions({ q: catalog.query }),
    enabled: online && searching,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const offline = !online || (catalog.isError && catalog.items.length === 0);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-5 pb-6 md:gap-8 md:px-8 md:pt-10">
      <div className="flex flex-col gap-4 md:gap-6">
        <PageTitle className="max-md:sr-only">{t("heading")}</PageTitle>
        <div className="flex gap-2.5">
          <SearchField
            label={t("searchPlaceholder")}
            value={q}
            onChange={setQ}
            className="w-auto flex-1 shrink"
          />
          <CreateSongMenu />
        </div>
      </div>

      {offline ? (
        <DeviceSongs
          q={q}
          notice={
            <p className="flex items-center gap-2.5 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
              <CloudOff className="size-4.5 shrink-0 text-muted-foreground" />
              {online ? t("serverDown") : t("noNetwork")}
              {online && (
                <Button
                  variant="link"
                  size="sm"
                  className="ml-auto h-auto p-0"
                  onClick={catalog.retry}
                >
                  {t("retry")}
                </Button>
              )}
            </p>
          }
        />
      ) : (
        <>
          {/* A filter is a search too: its songs come right under it, not below the shelves. */}
          {!searching && filters.length === 0 && (
            <>
              <RecentSongs />
              <ArtistShelf />
              <CollectionShelf />
            </>
          )}

          {searching && artists.data && artists.data.length > 0 && !chords && (
            <ul aria-label={t("artists")} className={`${shelfClass} gap-2`}>
              {artists.data.map((artist) => (
                <li key={artist.id} className="shrink-0">
                  <Link
                    href={artistHref(artist)}
                    className="flex h-11 items-center gap-2 rounded-full bg-surface-2 pr-4 pl-1 font-medium text-sm outline-none transition-colors hover:bg-foreground/15 focus-visible:ring-3 focus-visible:ring-ring"
                  >
                    <ArtistCover
                      artist={artist.name}
                      picture={artist.pictureSmallUrl}
                      className="size-9 rounded-full text-xs"
                    />
                    {artist.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              {searching ? (
                <SectionTitle className={chords ? undefined : "sr-only"}>
                  {chords
                    ? t("onlyChords", { chords: chords.join(" ") })
                    : t("results")}
                </SectionTitle>
              ) : (
                <Segmented
                  label={t("charts")}
                  options={CHARTS.map((id) => ({
                    id,
                    label: t(`chart.${id}`),
                  }))}
                  value={chart}
                  onChange={setChart}
                  className="max-md:w-full"
                />
              )}
              <SongFilters value={filters} onChange={setFilters} />
            </div>
            <SongResults
              catalog={catalog}
              ranked={!searching && chart !== "new"}
              filtered={filters.length > 0}
              onReset={() => setFilters([])}
            />
          </section>
        </>
      )}
    </div>
  );
}
