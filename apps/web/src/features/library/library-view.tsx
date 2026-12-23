"use client";

import { useQuery } from "@tanstack/react-query";
import { Bookmark, CloudCheck, Heart, LibraryBig, Music } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PageTitle, SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useAuthSheet } from "@/features/auth/auth-sheet";
import { useSession } from "@/features/auth/use-session";
import { isCapacitor } from "@/features/song/links";
import {
  SongCard,
  songListClass,
  SongListSkeleton,
} from "@/features/songs/song-card";
import { Link } from "@/i18n/navigation";
import { spring } from "@/lib/motion";
import {
  type ArrangementListItem,
  type ArrangementView,
  useTRPC,
} from "@/lib/trpc";

import { listOffline } from "./offline-store";
import { OFFLINE_SONGS_KEY } from "./offline-sync";

const TABS = ["saved", "liked", "mine"] as const;
type Tab = (typeof TABS)[number];

function toListItem(view: ArrangementView): ArrangementListItem {
  return {
    id: view.id,
    artist: view.artist.name,
    artistSlug: view.artist.slug,
    artistPictureSmallUrl: view.artist.pictureSmallUrl,
    title: view.song.title,
    songSlug: view.song.slug,
    views: view.stats.views,
    likes: view.stats.likes,
    chords: view.chords,
    level: view.summary?.level ?? null,
    tabs: view.summary?.tabs ?? false,
    instruments: view.summary?.instruments ?? [],
  };
}

export function LibraryView() {
  const t = useTranslations("library");
  const trpc = useTRPC();
  const session = useSession();
  const openAuth = useAuthSheet();
  const [tab, setTab] = useState<Tab>("saved");
  const signedIn = Boolean(session.data?.user);

  // In the app the saved list comes from the device, so it works offline.
  const savedOffline = useQuery({
    queryKey: OFFLINE_SONGS_KEY,
    queryFn: listOffline,
    enabled: isCapacitor,
  });
  const savedRemote = useQuery({
    ...trpc.library.saved.queryOptions(),
    enabled: signedIn && !isCapacitor,
  });
  const liked = useQuery({
    ...trpc.library.liked.queryOptions(),
    enabled: signedIn && tab === "liked",
  });
  const mine = useQuery({
    ...trpc.library.mine.queryOptions(),
    enabled: signedIn && tab === "mine",
  });

  const saved = isCapacitor ? savedOffline : savedRemote;
  const current =
    tab === "saved"
      ? { ...saved, data: saved.data?.map(toListItem) }
      : tab === "liked"
        ? liked
        : mine;

  if (
    !session.isPending &&
    !signedIn &&
    !(isCapacitor && savedOffline.data?.length)
  ) {
    return (
      <Shell>
        <Empty
          icon={LibraryBig}
          title={t("signInTitle")}
          hint={t("signInHint")}
        >
          <Button onClick={() => openAuth()}>{t("signIn")}</Button>
        </Empty>
      </Shell>
    );
  }

  const empty = {
    saved: {
      icon: Bookmark,
      text: t("emptySaved"),
      link: "/songs",
      action: t("browse"),
    },
    liked: {
      icon: Heart,
      text: t("emptyLiked"),
      link: "/songs",
      action: t("browse"),
    },
    mine: {
      icon: Music,
      text: t("emptyMine"),
      link: "/songs/new",
      action: t("add"),
    },
  }[tab];

  return (
    <Shell>
      <Segmented
        label={t("show")}
        options={TABS.map((id) => ({ id, label: t(id) }))}
        value={tab}
        onChange={setTab}
        // The names differ in length, so each takes its own width.
        className="max-sm:w-full max-sm:[&>button]:px-3"
      />

      {current.isPending &&
      (current.fetchStatus !== "idle" || session.isPending || isCapacitor) ? (
        <SongListSkeleton />
      ) : current.isError ? (
        <p className="text-muted-foreground text-sm">{t("loadFailed")}</p>
      ) : !current.data?.length ? (
        <Empty icon={empty.icon} title={empty.text}>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href={empty.link} />}
          >
            {empty.action}
          </Button>
        </Empty>
      ) : (
        <section className="flex flex-col gap-3">
          <SectionTitle>
            {t("count", { count: current.data.length })}
          </SectionTitle>
          <ul className={songListClass}>
            <AnimatePresence mode="popLayout" initial={true}>
              {current.data.map((item, index) => (
                <motion.li
                  key={`${tab}:${item.id}`}
                  layout
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ ...spring.soft, delay: index * 0.045 }}
                >
                  <SongCard
                    item={item}
                    badge={
                      tab === "saved" && isCapacitor ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-saved/15 px-1.5 text-saved text-xs">
                          <CloudCheck className="size-3" />
                          {t("offline")}
                        </span>
                      ) : null
                    }
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("library");
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-5 pb-6 md:gap-7 md:px-8 md:pt-10">
      <PageTitle>{t("title")}</PageTitle>
      {children}
    </div>
  );
}

function Empty({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: typeof Bookmark;
  title: string;
  hint?: string;
  children?: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring.soft}
      className="flex flex-col items-center gap-2 px-4 py-14 text-center md:py-20"
    >
      <span className="mb-2 flex size-14 items-center justify-center rounded-[18px] bg-tile-2 text-on-pastel">
        <Icon className="size-6" />
      </span>
      <p className="max-w-xs text-balance font-medium">{title}</p>
      {hint && (
        <p className="max-w-xs text-balance text-muted-foreground text-sm">
          {hint}
        </p>
      )}
      <div className="mt-3">{children}</div>
    </motion.div>
  );
}
