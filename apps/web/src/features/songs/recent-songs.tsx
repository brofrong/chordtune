"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { SectionTitle } from "@/components/headings";
import { useSession } from "@/features/auth/use-session";
import { toListItem } from "@/features/library/list-item";
import { useVisitedSongs } from "@/features/library/use-device-songs";
import { songHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { type ArrangementListItem, useTRPC } from "@/lib/trpc";

import { shelfClass } from "./shelves";
import { ArtistCover } from "./song-card";

const SHOWN = 12;

/** The way back to what was played last: songs opened here, then ones played elsewhere. */
export function RecentSongs() {
  const t = useTranslations("songs");
  const trpc = useTRPC();
  const signedIn = Boolean(useSession().data?.user);
  const visited = useVisitedSongs();
  const played = useQuery({
    ...trpc.library.recent.queryOptions(),
    enabled: signedIn,
  });
  if (!visited.data) {
    return null;
  }
  const here = visited.data.map(toListItem);
  // Arrangements of one song share its address, so they are one row.
  const songs = new Map<string, ArrangementListItem>();
  for (const item of [...here, ...(played.data ?? [])]) {
    const address = `${item.artistSlug}/${item.songSlug}`;
    if (!songs.has(address)) {
      songs.set(address, item);
    }
  }
  const items = [...songs.values()].slice(0, SHOWN);
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{t("recent")}</SectionTitle>
      <ul className={`${shelfClass} gap-2`}>
        {items.map((item) => (
          <li key={item.id} className="shrink-0">
            <Link
              href={songHref(item)}
              className="flex h-16 max-w-60 items-center gap-3 rounded-2xl bg-surface pr-4 pl-2 outline-none transition-colors hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring active:scale-[0.98]"
            >
              <ArtistCover
                artist={item.artist}
                picture={item.artistPictureSmallUrl}
                className="size-12 shrink-0 rounded-xl text-sm"
              />
              <span className="min-w-0">
                <span className="block truncate font-medium text-sm">
                  {item.title}
                </span>
                <span className="block truncate text-muted-foreground text-xs leading-5">
                  {item.artist}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
