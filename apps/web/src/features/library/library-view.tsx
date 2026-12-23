"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Heart, LockKeyhole, Music, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { PageTitle } from "@/components/headings";
import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useAuthSheet } from "@/features/auth/auth-sheet";
import { useSession } from "@/features/auth/use-session";
import {
  SongCard,
  songListClass,
  SongListSkeleton,
} from "@/features/songs/song-card";
import { Link } from "@/i18n/navigation";
import { useOnline } from "@/lib/network";
import { type ArrangementListItem, useTRPC } from "@/lib/trpc";

import { formatSize } from "./format-size";
import { toListItem } from "./list-item";
import { OFFLINE_SONGS_KEY, type SavedSong } from "./offline-store";
import { dropSong } from "./saved-songs";
import { useSavedSongs } from "./use-device-songs";
import { useSavedSongsApi } from "./use-saved-songs-api";

const TABS = ["saved", "liked", "mine"] as const;
type Tab = (typeof TABS)[number];

/** «Моё»: songs on this device, which need neither an account nor a network, then liked and own. */
export function LibraryView() {
  const t = useTranslations("library");
  const [tab, setTab] = useState<Tab>("saved");
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-5 pb-6 md:gap-7 md:px-8 md:pt-10">
      <PageTitle className="max-md:sr-only">{t("title")}</PageTitle>
      <Segmented
        label={t("show")}
        options={TABS.map((id) => ({ id, label: t(id) }))}
        value={tab}
        onChange={setTab}
        // The names differ in length, so each takes its own width.
        className="max-sm:w-full max-sm:[&>button]:px-3"
      />
      {tab === "saved" ? <Saved /> : <Account key={tab} tab={tab} />}
    </div>
  );
}

function Saved() {
  const t = useTranslations("library");
  const locale = useLocale();
  const openAuth = useAuthSheet();
  const session = useSession();
  const online = useOnline();
  const saved = useSavedSongs();
  const [editing, setEditing] = useState(false);

  if (saved.isPending) {
    return <SongListSkeleton />;
  }
  if (!saved.data?.length) {
    return (
      <Empty icon={Bookmark} title={t("emptySaved")}>
        <Browse />
      </Empty>
    );
  }
  const size = saved.data.reduce((sum, song) => sum + song.size, 0);
  // Known for sure to be a guest: without a network the session can't be asked for.
  const guest = online && !session.isPending && !session.data?.user;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 text-muted-foreground text-sm">
        <p>
          {t("onDevice", {
            count: saved.data.length,
            size: formatSize(size, locale),
          })}
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="-mr-3"
          onClick={() => setEditing(!editing)}
        >
          {editing ? t("done") : t("edit")}
        </Button>
      </div>
      <ul className={songListClass}>
        {saved.data.map((song) => (
          <li key={song.arrangement.id} className="flex items-center">
            <div className="min-w-0 flex-1">
              <SongCard item={toListItem(song.arrangement)} />
            </div>
            {editing && <RemoveButton song={song} />}
          </li>
        ))}
      </ul>
      {guest && (
        <p className="mt-3 text-muted-foreground text-sm">
          {t.rich("guestHint", {
            link: (text) => (
              <Button
                variant="link"
                className="h-auto p-0"
                onClick={() => openAuth()}
              >
                {text}
              </Button>
            ),
          })}
        </p>
      )}
    </section>
  );
}

function RemoveButton({ song }: { song: SavedSong }) {
  const t = useTranslations("library");
  const locale = useLocale();
  const api = useSavedSongsApi();
  const trpc = useTRPC();
  const online = useOnline();
  const toast = useToast();
  const signedIn = Boolean(useSession().data?.user);
  const queryClient = useQueryClient();
  const { arrangement, size } = song;
  return (
    <span className="flex shrink-0 items-center gap-1 pl-1 text-muted-foreground text-xs tabular-nums">
      {formatSize(size, locale)}
      <Button
        variant="ghost"
        size="icon"
        aria-label={t("remove", { title: arrangement.song.title })}
        onClick={async () => {
          try {
            await dropSong(arrangement.id, signedIn && online ? api : null);
          } catch {
            toast(t("removeFailed"), "error");
          }
          void queryClient.invalidateQueries({ queryKey: OFFLINE_SONGS_KEY });
          void queryClient.invalidateQueries(trpc.library.pathFilter());
        }}
      >
        <X />
      </Button>
    </span>
  );
}

function Account({ tab }: { tab: "liked" | "mine" }) {
  const t = useTranslations("library");
  const trpc = useTRPC();
  const session = useSession();
  const online = useOnline();
  const openAuth = useAuthSheet();
  const signedIn = Boolean(session.data?.user);
  const liked = useQuery({
    ...trpc.library.liked.queryOptions(),
    enabled: signedIn && tab === "liked",
  });
  const mine = useQuery({
    ...trpc.library.mine.queryOptions(),
    enabled: signedIn && tab === "mine",
  });
  const songs = tab === "liked" ? liked : mine;
  const icon = tab === "liked" ? Heart : Music;

  if (mine.data?.length && tab === "mine") {
    return (
      <ul className={songListClass}>
        {mine.data.map((item) => (
          <li key={item.id}>
            <SongCard
              item={item}
              exact
              badge={
                item.status === "draft" ? (
                  <LockKeyhole
                    role="img"
                    aria-label={t("private")}
                    className="size-3.5 shrink-0"
                  />
                ) : undefined
              }
            />
          </li>
        ))}
      </ul>
    );
  }
  if (songs.data?.length) {
    return <Songs items={songs.data} />;
  }
  if (!online) {
    return <Empty icon={icon} title={t("needNetwork")} />;
  }
  if (session.isPending || (signedIn && songs.isPending)) {
    return <SongListSkeleton />;
  }
  if (!signedIn) {
    return (
      <Empty icon={icon} title={t("signInTitle")}>
        <Button onClick={() => openAuth()}>{t("signIn")}</Button>
      </Empty>
    );
  }
  if (songs.isError) {
    return (
      <Empty icon={icon} title={t("loadFailed")}>
        <Button variant="outline" onClick={() => void songs.refetch()}>
          {t("retry")}
        </Button>
      </Empty>
    );
  }
  return tab === "liked" ? (
    <Empty icon={Heart} title={t("emptyLiked")}>
      <Browse />
    </Empty>
  ) : (
    <Empty icon={Music} title={t("emptyMine")}>
      <Button
        variant="outline"
        nativeButton={false}
        render={<Link href="/songs/new" />}
      >
        {t("add")}
      </Button>
    </Empty>
  );
}

function Songs({ items }: { items: ArrangementListItem[] }) {
  return (
    <ul className={songListClass}>
      {items.map((item) => (
        <li key={item.id}>
          <SongCard item={item} />
        </li>
      ))}
    </ul>
  );
}

function Browse() {
  const t = useTranslations("library");
  return (
    <Button
      variant="outline"
      nativeButton={false}
      render={<Link href="/songs" />}
    >
      {t("browse")}
    </Button>
  );
}

function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Bookmark;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-14 text-center md:py-20">
      <span className="mb-2 flex size-14 items-center justify-center rounded-[18px] bg-tile-2 text-on-pastel">
        <Icon className="size-6" />
      </span>
      <p className="max-w-xs text-balance font-medium">{title}</p>
      <div className="mt-3">{children}</div>
    </div>
  );
}
