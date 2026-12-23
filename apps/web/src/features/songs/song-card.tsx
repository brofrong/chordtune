"use client";

import { ArrowDownToLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { getFile } from "@/features/library/offline-store";
import { useIsSaved } from "@/features/library/use-device-songs";
import { songHref, versionHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import type { ArrangementListItem } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import { chordPreview } from "./chord-preview";
import { coverColors, initials } from "./cover";

/**
 * The artist's picture over its initials cover, which stays when there is none. Without a network
 * the picture comes from the device, where saved songs keep it.
 */
export function ArtistCover({
  artist,
  picture,
  className,
}: {
  artist: string;
  picture?: string | null;
  className?: string;
}) {
  const [from, to] = coverColors(artist);
  const [failed, setFailed] = useState<string | null>(null);
  const [copy, setCopy] = useState<string | null>(null);

  useEffect(() => {
    if (!failed) {
      return;
    }
    let url: string | null = null;
    let left = false;
    getFile(failed)
      .then((blob) => {
        if (blob && !left) {
          url = URL.createObjectURL(blob);
          setCopy(url);
        }
      })
      .catch(() => {});
    return () => {
      left = true;
      setCopy(null);
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [failed]);

  const source = failed === picture ? copy : picture;
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-13 shrink-0 items-center justify-center overflow-hidden rounded-[14px] font-bold text-on-pastel text-sm tracking-tight",
        className,
      )}
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      {initials(artist)}
      {source && (
        // A plain img: the static Capacitor export has no image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={source}
          alt=""
          loading="lazy"
          onError={() => source === picture && setFailed(picture)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  );
}

/** Lists of songs: one column on phones, two from tablets up. */
export const songListClass =
  "-mx-2 grid grid-cols-1 gap-x-6 gap-y-0.5 md:grid-cols-2";

export function SongListSkeleton() {
  return (
    <ul className={songListClass}>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <li key={index} className="flex h-17 items-center gap-3 p-2">
          <span className="size-13 animate-pulse rounded-[14px] bg-surface-2" />
          <span className="h-4 w-40 animate-pulse rounded-full bg-surface-2" />
        </li>
      ))}
    </ul>
  );
}

/** A song in a list: what it is on the left, what it takes to play it on the right. */
export function SongCard({
  item,
  rank,
  ofArtist = false,
  exact = false,
  badge,
}: {
  item: ArrangementListItem;
  /** Its place in a chart. */
  rank?: number;
  /** Listed among the songs of its artist, so the row does without the name and the picture. */
  ofArtist?: boolean;
  /** In a list of someone's arrangements: opens this one, not the one at the song's address. */
  exact?: boolean;
  badge?: React.ReactNode;
}) {
  const t = useTranslations("songs");
  const saved = useIsSaved(item.id);
  const mark = saved && (
    <ArrowDownToLine
      role="img"
      aria-label={t("onDevice")}
      className="size-3.5 shrink-0 text-saved"
    />
  );
  const { shown, more } = chordPreview(item.chords);
  const facts = [
    item.level && t(`level.${item.level}`),
    (item.tabs || item.instruments.length > 0) && t("tabsMark"),
  ].filter(Boolean);
  return (
    <Link
      href={(exact ? versionHref : songHref)(item)}
      className={cn(
        "flex items-center gap-3 rounded-2xl p-2 outline-none transition-[background-color,transform] hover:bg-surface focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.99] active:bg-surface",
        ofArtist ? "h-15" : "h-17",
      )}
    >
      {rank !== undefined && (
        <span className="w-5 shrink-0 text-center text-muted-foreground text-sm tabular-nums">
          {rank}
        </span>
      )}
      {!ofArtist && (
        <ArtistCover
          artist={item.artist}
          picture={item.artistPictureSmallUrl}
        />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-medium">
          <span className="truncate">{item.title}</span>
          {ofArtist && mark}
        </span>
        <span className="flex items-center gap-1.5 text-muted-foreground text-sm">
          {!ofArtist && mark}
          <span className="truncate">
            {[!ofArtist && item.artist, item.line && `«${item.line}»`]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {badge}
        </span>
      </span>
      <span
        // The line that was found needs the room more.
        className={cn("shrink-0 text-right", item.line && "max-sm:hidden")}
      >
        <span className="block font-medium text-chord text-sm">
          {shown.join(" ")}
          {more > 0 && <span className="text-muted-foreground"> +{more}</span>}
        </span>
        <span className="block text-muted-foreground text-xs leading-5">
          {facts.join(" · ")}
        </span>
      </span>
    </Link>
  );
}
