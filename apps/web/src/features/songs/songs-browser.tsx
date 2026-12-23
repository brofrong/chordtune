"use client";

import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PageTitle, SectionTitle } from "@/components/headings";
import { artistHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { spring } from "@/lib/motion";
import { useTRPC } from "@/lib/trpc";
import { useDebouncedValue } from "@/lib/use-debounced-value";

import { CreateSongMenu } from "./create-song-menu";
import {
  ArtistCover,
  SongCard,
  songListClass,
  SongListSkeleton,
} from "./song-card";

export function SongsBrowser() {
  const t = useTranslations("songs");
  const trpc = useTRPC();
  const [q, setQ] = useState("");
  const query = useDebouncedValue(q.trim(), 200);
  const searching = query.length > 0;

  const popular = useQuery({
    ...trpc.songs.list.queryOptions(),
    enabled: !searching,
  });
  const found = useQuery({
    ...trpc.search.query.queryOptions({ q: query }),
    enabled: searching,
    retry: false,
  });
  const artists = useQuery({
    ...trpc.artists.search.queryOptions({ q: query }),
    enabled: searching,
    retry: false,
  });
  const current = searching ? found : popular;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 pt-5 pb-6 md:gap-9 md:px-8 md:pt-10">
      <div className="flex flex-col gap-5 md:gap-6">
        <PageTitle>{t("heading")}</PageTitle>
        <div className="flex max-w-3xl gap-2.5">
          <label className="flex h-13 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-border bg-surface px-4.5 text-muted-foreground transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 md:h-14 md:px-5">
            <Search className="size-5 shrink-0" />
            <input
              type="search"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder={t("searchPlaceholder")}
              className="h-full min-w-0 flex-1 text-ellipsis bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:opacity-60 [&::-webkit-search-cancel-button]:grayscale"
            />
          </label>
          <CreateSongMenu />
        </div>
      </div>

      {searching && artists.data && artists.data.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle>{t("artists")}</SectionTitle>
          <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 py-1 md:-mx-8 md:px-8">
            {artists.data.map((artist) => (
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
                  <span className="w-full truncate text-sm">{artist.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <SectionTitle
          note={searching && current.isSuccess ? current.data.length : null}
        >
          {searching ? t("results") : t("popular")}
        </SectionTitle>
        {current.isPending ? (
          <SongListSkeleton />
        ) : current.isError ? (
          <p className="text-muted-foreground text-sm">
            {t("searchUnavailable")}
          </p>
        ) : current.data.length === 0 ? (
          <Link
            href="/songs/new"
            className="rounded-2xl border border-border bg-surface px-6 py-10 text-center text-muted-foreground transition-colors hover:text-foreground"
          >
            {t("empty")}
          </Link>
        ) : (
          <ul className={songListClass}>
            <AnimatePresence mode="popLayout" initial={true}>
              {current.data.map((item, index) => (
                <motion.li
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ ...spring.soft, delay: index * 0.045 }}
                >
                  <SongCard item={item} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </div>
  );
}
