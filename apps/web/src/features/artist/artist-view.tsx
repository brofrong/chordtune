"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { BackButton } from "@/components/back-button";
import { PageTitle } from "@/components/headings";
import { wikipediaUrl } from "@/features/song/links";
import { ArtistCover } from "@/features/songs/song-card";
import { Link } from "@/i18n/navigation";
import type { RouterOutputs } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import { ArtistSongs } from "./artist-songs";
import { RelinkButton } from "./relink-button";

export type ArtistPage = RouterOutputs["artists"]["bySlug"];

/** Profile from Deezer and Wikipedia, then the artist's songs here. */
export function ArtistView({ artist }: { artist: ArtistPage }) {
  const t = useTranslations("artist");
  const names = useTranslations("collections.name");
  const [expanded, setExpanded] = useState(false);
  const subtitle = [
    artist.wiki?.description,
    // The number stays with its word when the line breaks.
    t("songCount", { count: artist.songCount }).replaceAll(" ", "\u00a0"),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 pt-3 pb-6 md:gap-9 md:px-8 md:pt-6">
      <BackButton label={t("back")} fallback="/songs" />

      <header className="flex items-center gap-4 md:gap-7">
        <ArtistCover
          artist={artist.name}
          picture={artist.pictureUrl}
          className="size-24 rounded-full text-2xl md:size-40 md:text-4xl"
        />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5 md:gap-2">
          <PageTitle className="max-w-full break-words text-3xl md:text-5xl">
            {artist.name}
          </PageTitle>
          <p className="text-muted-foreground">{subtitle}</p>
          {artist.genres.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 pt-1">
              {artist.genres.map((genre) => (
                <li key={genre}>
                  <Link
                    href={`/collections/${genre}`}
                    className="flex h-9 items-center rounded-full bg-surface-2 px-3.5 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
                  >
                    {names(genre)}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <RelinkButton artist={artist} />
        </div>
      </header>

      {artist.wiki && (
        <section className="flex max-w-3xl flex-col gap-1">
          <p
            lang={artist.wiki.lang}
            className={cn(
              "leading-relaxed",
              !expanded && "line-clamp-2 md:line-clamp-3",
            )}
          >
            {artist.wiki.extract}
          </p>
          <div className="flex items-center justify-between gap-4 text-muted-foreground text-sm">
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
              className="min-h-9 font-medium text-foreground transition-colors hover:text-chord"
            >
              {expanded ? t("less") : t("more")}
            </button>
            <a
              href={wikipediaUrl(artist.wiki)}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-9 items-center text-right text-xs transition-colors hover:text-foreground"
            >
              {t("source")}
            </a>
          </div>
        </section>
      )}

      <ArtistSongs artist={artist} />
    </div>
  );
}
