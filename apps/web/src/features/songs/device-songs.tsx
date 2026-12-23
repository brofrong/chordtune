"use client";

import { useTranslations } from "next-intl";

import { SectionTitle } from "@/components/headings";
import { toListItem } from "@/features/library/list-item";
import {
  useSavedSongs,
  useVisitedSongs,
} from "@/features/library/use-device-songs";
import type { ArrangementView } from "@/lib/trpc";

import { findLocal } from "./find-local";
import { SongCard, songListClass } from "./song-card";

/** The catalogue without a network: what is on the device, with the same search field. */
export function DeviceSongs({
  q,
  notice,
}: {
  q: string;
  notice: React.ReactNode;
}) {
  const t = useTranslations("songs");
  const saved = useSavedSongs();
  const visited = useVisitedSongs();
  if (saved.isPending || visited.isPending) {
    return notice;
  }
  const kept = (saved.data ?? []).map((song) => song.arrangement);
  const ids = new Set(kept.map((song) => song.id));
  const opened = (visited.data ?? []).filter((song) => !ids.has(song.id));
  const lists = [
    { title: t("onDeviceTitle"), songs: findLocal(kept, q) },
    { title: t("recent"), songs: findLocal(opened, q) },
  ].filter((list) => list.songs.length > 0);

  return (
    <>
      {notice}
      {lists.length === 0 && (
        <p className="py-12 text-center text-muted-foreground">
          {kept.length + opened.length === 0
            ? t("deviceEmpty")
            : t("deviceNothing")}
        </p>
      )}
      {lists.map(({ title, songs }) => (
        <section key={title} className="flex flex-col gap-3">
          <SectionTitle>{title}</SectionTitle>
          <DeviceList songs={songs} />
        </section>
      ))}
    </>
  );
}

function DeviceList({ songs }: { songs: ArrangementView[] }) {
  return (
    <ul className={songListClass}>
      {songs.map((song) => (
        <li key={song.id}>
          <SongCard item={toListItem(song)} />
        </li>
      ))}
    </ul>
  );
}
