"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { SectionTitle } from "@/components/headings";
import { artistHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { useTRPC } from "@/lib/trpc";

import { ArtistCover } from "./song-card";

const STALE_MS = 300_000;

/** A row that scrolls sideways to the very edges of the screen. */
export const shelfClass =
  "-mx-4 flex overflow-x-auto px-4 pt-1 pb-1 [scrollbar-width:none] md:-mx-8 md:px-8";

/** The most played artists and the way to all of them. */
export function ArtistShelf() {
  const t = useTranslations("songs");
  const trpc = useTRPC();
  const top = useQuery({
    ...trpc.songs.topArtists.queryOptions(),
    staleTime: STALE_MS,
  });
  if (!top.data?.length) {
    return null;
  }
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle
        note={
          <Link
            href="/artists"
            className="flex min-h-9 items-center gap-0.5 rounded-full outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {t("allArtists")}
            <ChevronRight className="size-4" />
          </Link>
        }
        className="items-center"
      >
        {t("artists")}
      </SectionTitle>
      <ul className={`${shelfClass} gap-4 md:gap-6`}>
        {top.data.map((artist) => (
          <li key={artist.id}>
            <Link
              href={artistHref(artist)}
              className="flex w-18 flex-col items-center gap-2 rounded-2xl text-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:w-20"
            >
              <ArtistCover
                artist={artist.name}
                picture={artist.pictureSmallUrl}
                className="size-18 rounded-full text-lg md:size-20"
              />
              <span className="w-full truncate text-sm">{artist.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Songs gathered by what they take to play and by genre. */
export function CollectionShelf() {
  const t = useTranslations("collections");
  const trpc = useTRPC();
  const collections = useQuery({
    ...trpc.songs.collections.queryOptions(),
    staleTime: STALE_MS,
  });
  if (!collections.data?.length) {
    return null;
  }
  return (
    <section>
      <h2 className="sr-only">{t("title")}</h2>
      <ul className={`${shelfClass} gap-2`}>
        {collections.data.map((collection) => (
          <li key={collection.id} className="shrink-0">
            <Link
              href={`/collections/${collection.id}`}
              className="flex h-16 items-center gap-4 rounded-full bg-surface pr-6 pl-3 outline-none transition-colors hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring active:scale-[0.98]"
            >
              <span className="flex">
                {collection.artists.map((artist) => (
                  <ArtistCover
                    key={artist.name}
                    artist={artist.name}
                    picture={artist.pictureSmallUrl}
                    className="-mr-2.5 size-10 rounded-full text-[10px] ring-2 ring-surface"
                  />
                ))}
              </span>
              <span className="whitespace-nowrap">
                <span className="block font-medium text-sm">
                  {t(`name.${collection.id}`)}
                </span>
                <span className="block text-muted-foreground text-xs leading-5">
                  {t("songCount", { count: collection.songCount })}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
