"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PageTitle, SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { wikipediaUrl } from "@/features/song/links";
import {
  ArtistCover,
  SongCard,
  songListClass,
} from "@/features/songs/song-card";
import { useRouter } from "@/i18n/navigation";
import type { RouterOutputs } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import { RelinkButton } from "./relink-button";

export type ArtistPage = RouterOutputs["artists"]["bySlug"];

/** Profile from Deezer and Wikipedia, then the artist's most viewed songs here. */
export function ArtistView({ artist }: { artist: ArtistPage }) {
  const t = useTranslations("artist");
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const subtitle = [
    artist.wiki?.description,
    t("songCount", { count: artist.songCount }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 pt-3 pb-6 md:gap-9 md:px-8 md:pt-6">
      <Button
        variant="secondary"
        size="icon"
        aria-label={t("back")}
        onClick={() =>
          window.history.length > 1 ? router.back() : router.push("/songs")
        }
      >
        <ChevronLeft />
      </Button>

      <header className="flex flex-col items-center gap-4 text-center md:flex-row md:gap-7 md:text-left">
        <ArtistCover
          artist={artist.name}
          picture={artist.pictureUrl}
          className="size-36 rounded-full text-4xl md:size-40"
        />
        <div className="flex min-w-0 max-w-full flex-col items-center gap-2 md:items-start">
          <PageTitle className="max-w-full break-words">
            {artist.name}
          </PageTitle>
          <p className="text-muted-foreground">{subtitle}</p>
          <RelinkButton artist={artist} />
        </div>
      </header>

      {artist.wiki && (
        <section className="flex max-w-3xl flex-col gap-1">
          <p
            lang={artist.wiki.lang}
            className={cn("leading-relaxed", !expanded && "line-clamp-4")}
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

      <section className="flex flex-col gap-3">
        <SectionTitle>{t("songs")}</SectionTitle>
        {artist.top.length === 0 ? (
          <p className="text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className={songListClass}>
            {artist.top.map((item) => (
              <li key={item.id}>
                <SongCard item={item} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
