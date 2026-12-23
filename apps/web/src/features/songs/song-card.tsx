"use client";

import { Eye, Heart } from "lucide-react";
import { useState } from "react";

import { songHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { formatCount } from "@/lib/format";
import type { ArrangementListItem } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import { coverColors, initials } from "./cover";

/** The artist's picture over its initials cover, which stays when there is none or it fails to load. */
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
      {picture && failed !== picture && (
        // A plain img: the static Capacitor export has no image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={picture}
          alt=""
          loading="lazy"
          onError={() => setFailed(picture)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  );
}

/** Lists of songs: one column on phones, two from tablets up. */
export const songListClass = "grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-3";

export function SongListSkeleton() {
  return (
    <ul className={songListClass}>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <li
          key={index}
          className="h-[74px] animate-pulse rounded-2xl bg-surface-2/60"
        />
      ))}
    </ul>
  );
}

/** A song in a list: cover, title, artist and compact counters — no chords. */
export function SongCard({
  item,
  badge,
}: {
  item: ArrangementListItem;
  badge?: React.ReactNode;
}) {
  return (
    <Link
      href={songHref(item)}
      className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-2.5 pr-4 outline-none transition-[background-color,transform] hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.99]"
    >
      <ArtistCover artist={item.artist} picture={item.artistPictureSmallUrl} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{item.title}</span>
        <span className="flex items-center gap-2 text-muted-foreground text-sm">
          <span className="truncate">{item.artist}</span>
          {badge}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3 text-muted-foreground text-xs tabular-nums max-[359px]:flex-col max-[359px]:items-start max-[359px]:gap-1">
        <span className="inline-flex items-center gap-1">
          <Heart className="size-3.5" />
          {formatCount(item.likes)}
        </span>
        <span className="inline-flex min-w-11 items-center gap-1">
          <Eye className="size-3.5" />
          {formatCount(item.views)}
        </span>
      </span>
    </Link>
  );
}
