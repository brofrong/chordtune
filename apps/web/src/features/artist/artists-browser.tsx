"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRef } from "react";

import { BackButton } from "@/components/back-button";
import { PageTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import type { Genre } from "@/features/collections/ids";
import { artistHref } from "@/features/song/links";
import { SearchField } from "@/features/songs/search-field";
import { shelfClass } from "@/features/songs/shelves";
import { ArtistCover, songListClass } from "@/features/songs/song-card";
import type { ArtistListItem } from "@/features/songs/use-catalog";
import { useKept } from "@/features/songs/use-kept";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { useOnline } from "@/lib/network";
import { useTRPC } from "@/lib/trpc";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

import { byLetter } from "./letters";

const SORTS = ["popular", "name"] as const;
/** With fewer artists the letters are all in sight anyway. */
const MIN_FOR_LETTERS = 24;

export function ArtistsBrowser() {
  const t = useTranslations("artists");
  const names = useTranslations("collections.name");
  const trpc = useTRPC();
  const locale = useLocale() as Locale;
  const online = useOnline();
  const [q, setQ] = useKept("artists:q", "");
  const [sort, setSort] = useKept<(typeof SORTS)[number]>(
    "artists:sort",
    "popular",
  );
  const [genre, setGenre] = useKept<Genre | null>("artists:genre", null);
  const query = useDebouncedValue(q.trim(), 120);

  const genres = useQuery({
    ...trpc.artists.genres.queryOptions(),
    staleTime: 300_000,
  });
  const list = useInfiniteQuery({
    ...trpc.artists.list.infiniteQueryOptions(
      { q: query, sort, genre: genre ?? undefined, locale },
      { getNextPageParam: (page) => page.next },
    ),
    placeholderData: keepPreviousData,
  });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const alphabetical = sort === "name" && query === "";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-3 pb-6 md:gap-7 md:px-8 md:pt-6">
      <div className="flex items-center gap-3">
        <BackButton label={t("back")} fallback="/songs" />
        <PageTitle className="text-3xl md:text-5xl">{t("title")}</PageTitle>
      </div>

      <div className="flex flex-col gap-3">
        <SearchField label={t("search")} value={q} onChange={setQ} />
        {genres.data && genres.data.length > 1 && (
          <fieldset className={`${shelfClass} min-w-0 gap-2`}>
            <legend className="sr-only">{t("genre")}</legend>
            {genres.data.map((item) => (
              <button
                key={item.genre}
                type="button"
                aria-pressed={genre === item.genre}
                onClick={() =>
                  setGenre(genre === item.genre ? null : item.genre)
                }
                className={cn(
                  "h-9 shrink-0 rounded-full px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
                  genre === item.genre
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface-2 text-muted-foreground hover:text-foreground",
                )}
              >
                {names(item.genre)}
              </button>
            ))}
          </fieldset>
        )}
        {query === "" && (
          <Segmented
            label={t("order")}
            options={SORTS.map((id) => ({ id, label: t(`sort.${id}`) }))}
            value={sort}
            onChange={setSort}
            className="max-md:w-full md:self-start"
          />
        )}
      </div>

      {list.isPending || list.isError ? (
        <p className="py-8 text-center text-muted-foreground">
          {!online ? t("noNetwork") : list.isError ? t("failed") : t("loading")}
        </p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{t("empty")}</p>
      ) : alphabetical ? (
        <Alphabet items={items} />
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6 md:gap-x-6 md:gap-y-7">
          {items.map((artist) => (
            <li key={artist.id}>
              <Link
                href={artistHref(artist)}
                className="flex flex-col items-center rounded-3xl text-center outline-none transition-transform focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.98]"
              >
                <ArtistCover
                  artist={artist.name}
                  picture={artist.pictureSmallUrl}
                  className="mb-2.5 aspect-square size-auto w-full rounded-full text-2xl"
                />
                <span className="w-full truncate font-medium text-sm">
                  {artist.name}
                </span>
                <span className="text-muted-foreground text-xs leading-5">
                  {t("songCount", { count: artist.songCount })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {list.hasNextPage && (
        <Button
          variant="secondary"
          className="self-center px-6"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t("more")}
        </Button>
      )}
    </div>
  );
}

function Alphabet({ items }: { items: ArtistListItem[] }) {
  const t = useTranslations("artists");
  const groups = byLetter(items);
  const sections = useRef(new Map<string, HTMLElement>());
  return (
    <div className="flex flex-col gap-5">
      {items.length >= MIN_FOR_LETTERS && (
        <nav aria-label={t("letters")} className="flex flex-wrap gap-1">
          {groups.map(({ letter }) => (
            <button
              key={letter}
              type="button"
              onClick={() =>
                sections.current.get(letter)?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                })
              }
              className="size-9 rounded-full font-medium text-muted-foreground text-sm outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
            >
              {letter}
            </button>
          ))}
        </nav>
      )}
      {groups.map(({ letter, items: group }) => (
        <section
          key={letter}
          ref={(element) => {
            if (element) {
              sections.current.set(letter, element);
            } else {
              sections.current.delete(letter);
            }
          }}
          aria-label={letter}
          className="scroll-mt-20"
        >
          <h2 className="pb-1 font-semibold text-muted-foreground text-sm">
            {letter}
          </h2>
          <ul className={songListClass}>
            {group.map((artist) => (
              <li key={artist.id}>
                <Link
                  href={artistHref(artist)}
                  className="flex h-17 items-center gap-3 rounded-2xl p-2 outline-none transition-colors hover:bg-surface focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-surface"
                >
                  <ArtistCover
                    artist={artist.name}
                    picture={artist.pictureSmallUrl}
                    className="rounded-full"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {artist.name}
                  </span>
                  <span className="shrink-0 text-muted-foreground text-sm">
                    {t("songCount", { count: artist.songCount })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
