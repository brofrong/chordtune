"use client";

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";

import { useOnline } from "@/lib/network";
import {
  type ArrangementListItem,
  type RouterInputs,
  type RouterOutputs,
  useTRPC,
} from "@/lib/trpc";
import { useDebouncedValue } from "@/lib/use-debounced-value";

import { useKnownChords } from "./known-chords";
import { type Filter, filterInput } from "./song-filters";

export type Chart = RouterInputs["songs"]["chart"]["chart"];
type Filters = NonNullable<RouterInputs["songs"]["chart"]["filters"]>;
export type CollectionId = NonNullable<Filters["collection"]>;

/** Songs by a query, or a chart of them while there is none; both a page at a time. */
export function useCatalog({
  q,
  chart,
  filters,
  within,
}: {
  q: string;
  chart: Chart;
  filters: readonly Filter[];
  /** Only the songs of an artist or a collection. */
  within?: Pick<Filters, "artistId" | "collection">;
}) {
  const trpc = useTRPC();
  const online = useOnline();
  const known = useKnownChords().chords;
  const query = useDebouncedValue(q.trim(), 120);
  const searching = q.trim() !== "" && query !== "";
  const input = { ...within, ...filterInput(filters, known) };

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
  const pages: { items: ArrangementListItem[] }[] | undefined =
    current.data?.pages;

  return {
    isPending: current.isPending,
    isError: current.isError,
    isPlaceholderData: current.isPlaceholderData,
    hasMore: current.hasNextPage,
    isLoadingMore: current.isFetchingNextPage,
    loadMore: () => void current.fetchNextPage(),
    retry: () => void current.refetch(),
    query,
    searching,
    items: uniqueById(pages?.flatMap((page) => page.items)),
    /** Set when the query was read as chords. */
    chords: searching ? (found.data?.pages[0]?.chords ?? null) : null,
  };
}
export type Catalog = ReturnType<typeof useCatalog>;

/** Pages are cut by place, so a song that moved in the chart meanwhile may come twice. */
function uniqueById(
  items: ArrangementListItem[] | undefined,
): ArrangementListItem[] {
  return [...new Map((items ?? []).map((item) => [item.id, item])).values()];
}

export type ArtistListItem = RouterOutputs["artists"]["list"]["items"][number];
