"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { SectionTitle } from "@/components/headings";
import { useSession } from "@/features/auth/use-session";
import { toListItem } from "@/features/library/list-item";
import { useVisitedSongs } from "@/features/library/use-device-songs";
import { songHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { useTRPC } from "@/lib/trpc";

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
  const ids = new Set(here.map((item) => item.id));
  const items = [
    ...here,
    ...(played.data ?? []).filter((item) => !ids.has(item.id)),
  ].slice(0, SHOWN);
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{t("recent")}</SectionTitle>
      <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:-mx-8 md:gap-4 md:px-8">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={songHref(item)}
              className="flex w-24 flex-col rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.98]"
            >
              <ArtistCover
                artist={item.artist}
                picture={item.artistPictureSmallUrl}
                className="mb-2 size-24 rounded-2xl text-xl"
              />
              <span className="truncate font-medium text-sm">{item.title}</span>
              <span className="truncate text-muted-foreground text-xs">
                {item.artist}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
