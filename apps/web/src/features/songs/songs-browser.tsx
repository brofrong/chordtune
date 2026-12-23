"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { CloudOff, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PageTitle, SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { artistHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { useOnline } from "@/lib/network";
import { type ArrangementListItem, useTRPC } from "@/lib/trpc";
import { useDebouncedValue } from "@/lib/use-debounced-value";

import { CreateSongMenu } from "./create-song-menu";
import { DeviceSongs } from "./device-songs";
import { useKnownChords } from "./known-chords";
import { RecentSongs } from "./recent-songs";
import {
  ArtistCover,
  SongCard,
  songListClass,
  SongListSkeleton,
} from "./song-card";
import { type Filter, filterInput, SongFilters } from "./song-filters";

const CHARTS = ["week", "all", "new"] as const;
type Chart = (typeof CHARTS)[number];

/** What was on the page, so coming back from a song finds it as it was left. */
const left: { q: string; chart: Chart; filters: Filter[] } = {
  q: "",
  chart: "week",
  filters: [],
};

export function SongsBrowser() {
  const t = useTranslations("songs");
  const trpc = useTRPC();
  const online = useOnline();
  const known = useKnownChords().chords;
  const [q, setQ] = useState(left.q);
  const [chart, setChart] = useState<Chart>(left.chart);
  const [filters, setFilters] = useState<Filter[]>(left.filters);
  const query = useDebouncedValue(q.trim(), 120);
  const searching = q.trim() !== "" && query !== "";
  const input = filterInput(filters, known);

  const charted = useInfiniteQuery({
    ...trpc.songs.chart.infiniteQueryOptions(
      { chart, filters: input },
      { getNextPageParam: (page) => page.next },
    ),
    enabled: online && !searching,
    placeholderData: keepPreviousData,
  });
  const found = useInfiniteQuery({
    ...trpc.songs.search.infiniteQueryOptions(
      { q: query, filters: input },
      { getNextPageParam: (page) => page.next },
    ),
    enabled: online && searching,
    // The last results stay while the next letter is searched for.
    placeholderData: keepPreviousData,
    retry: false,
  });
  const current = searching ? found : charted;
  const items = uniqueById(current.data?.pages.flatMap((page) => page.items));
  const chords = searching ? found.data?.pages[0]?.chords : null;

  const artists = useQuery({
    ...trpc.artists.search.queryOptions({ q: query }),
    enabled: online && searching,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const top = useQuery({
    ...trpc.songs.topArtists.queryOptions(),
    enabled: online && !searching,
    staleTime: 300_000,
  });

  const offline = !online || (current.isError && items.length === 0);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-5 pb-6 md:gap-8 md:px-8 md:pt-10">
      <div className="flex flex-col gap-4 md:gap-6">
        <PageTitle className="max-md:sr-only">{t("heading")}</PageTitle>
        <div className="flex gap-2.5">
          <label className="flex h-13 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-border bg-surface px-4.5 text-muted-foreground transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 md:h-14 md:px-5">
            <Search className="size-5 shrink-0" />
            <input
              type="search"
              value={q}
              onChange={(event) => {
                left.q = event.target.value;
                setQ(event.target.value);
              }}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchPlaceholder")}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              className="h-full min-w-0 flex-1 text-ellipsis bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:opacity-60 [&::-webkit-search-cancel-button]:grayscale"
            />
          </label>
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
                  onClick={() => void current.refetch()}
                >
                  {t("retry")}
                </Button>
              )}
            </p>
          }
        />
      ) : (
        <>
          {!searching && <RecentSongs />}

          {searching && artists.data && artists.data.length > 0 && !chords && (
            <ul
              aria-label={t("artists")}
              className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:-mx-8 md:px-8"
            >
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
                <SectionTitle>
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
                  onChange={(value) => {
                    left.chart = value;
                    setChart(value);
                  }}
                  className="max-md:w-full"
                />
              )}
              <SongFilters
                value={filters}
                onChange={(value) => {
                  left.filters = value;
                  setFilters(value);
                }}
              />
            </div>

            {current.isPending ? (
              <SongListSkeleton />
            ) : items.length === 0 ? (
              <NothingFound
                filtered={filters.length > 0}
                onReset={() => {
                  left.filters = [];
                  setFilters([]);
                }}
              />
            ) : (
              <>
                <ul
                  aria-busy={current.isPlaceholderData}
                  className={songListClass}
                >
                  {items.map((item, index) => (
                    <li key={item.id}>
                      <SongCard
                        item={item}
                        rank={
                          searching || chart === "new" ? undefined : index + 1
                        }
                      />
                    </li>
                  ))}
                </ul>
                {current.hasNextPage && (
                  <Button
                    variant="secondary"
                    className="mt-1 self-center px-6"
                    disabled={current.isFetchingNextPage}
                    onClick={() => void current.fetchNextPage()}
                  >
                    {t("more")}
                  </Button>
                )}
              </>
            )}
          </section>

          {!searching && top.data && top.data.length > 0 && (
            <section className="flex flex-col gap-4">
              <SectionTitle>{t("artists")}</SectionTitle>
              <ul className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:-mx-8 md:gap-6 md:px-8">
                {top.data.map((artist) => (
                  <li key={artist.id}>
                    <Link
                      href={artistHref(artist)}
                      className="flex w-20 flex-col items-center gap-2 rounded-2xl text-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <ArtistCover
                        artist={artist.name}
                        picture={artist.pictureSmallUrl}
                        className="size-20 rounded-full text-lg"
                      />
                      <span className="w-full truncate text-sm">
                        {artist.name}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Pages are cut by place, so a song that moved in the chart meanwhile may come twice. */
function uniqueById(
  items: ArrangementListItem[] | undefined,
): ArrangementListItem[] {
  return [...new Map((items ?? []).map((item) => [item.id, item])).values()];
}

function NothingFound({
  filtered,
  onReset,
}: {
  filtered: boolean;
  onReset: () => void;
}) {
  const t = useTranslations("songs");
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
