"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Pencil, Shield } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import { PageTitle } from "@/components/headings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SongCard } from "@/features/songs/song-card";
import { Link } from "@/i18n/navigation";
import { type Profile, useTRPC } from "@/lib/trpc";

import { AppearanceSection } from "./appearance-section";
import { Avatar } from "./avatar";
import { Section } from "./section";

export function ProfileView({ profile }: { profile: Profile }) {
  const t = useTranslations("profile");
  const format = useFormatter();
  const trpc = useTRPC();
  const list = useInfiniteQuery(
    trpc.profile.arrangements.infiniteQueryOptions(
      { userId: profile.id },
      { getNextPageParam: (page) => page.nextCursor },
    ),
  );
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-9 px-4 py-6 md:gap-12 md:px-8 md:py-10">
      <header className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex items-center gap-4 md:gap-6">
            <Avatar
              name={profile.name}
              image={profile.image}
              className="size-18 bg-tile-1 text-2xl text-on-pastel md:size-24 md:text-3xl"
            />
            <div className="flex min-w-0 flex-col gap-1.5">
              <PageTitle className="break-words text-3xl md:text-5xl">
                {profile.name}
              </PageTitle>
              <p className="flex flex-col text-muted-foreground text-sm sm:flex-row sm:gap-2">
                <span>@{profile.username}</span>
                <span aria-hidden className="max-sm:hidden">
                  ·
                </span>
                <span>
                  {t("since", {
                    date: format.dateTime(profile.createdAt, {
                      year: "numeric",
                      month: "long",
                    }),
                  })}
                </span>
              </p>
            </div>
          </div>
          <div className="flex gap-7 md:pl-30">
            <Figure>
              {t.rich("arrangements", {
                count: profile.stats.arrangements,
                n: figure,
              })}
            </Figure>
            <Figure>
              {t.rich("likes", { count: profile.stats.likes, n: figure })}
            </Figure>
            <Figure>
              {t.rich("saves", { count: profile.stats.saves, n: figure })}
            </Figure>
          </div>
        </div>
        {profile.isMe && (
          <div className="flex flex-wrap gap-2 md:pl-30 lg:pt-2 lg:pl-0">
            <Button
              variant="secondary"
              className="grow sm:grow-0"
              nativeButton={false}
              render={<Link href="/profile/edit" />}
            >
              <Pencil className="max-[359px]:hidden" />
              {t("edit")}
            </Button>
            <Button
              variant="secondary"
              className="grow sm:grow-0"
              nativeButton={false}
              render={<Link href="/profile/security" />}
            >
              <Shield className="max-[359px]:hidden" />
              {t("security")}
            </Button>
          </div>
        )}
      </header>

      {profile.isMe && <AppearanceSection />}

      <Section title={t("songs")}>
        {list.isPending ? (
          <div className="grid gap-3 md:grid-cols-2">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="h-[66px] animate-pulse rounded-2xl bg-surface-2"
              />
            ))}
          </div>
        ) : list.isError ? (
          <p className="text-muted-foreground text-sm">{t("loadFailed")}</p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground">{t("empty")}</p>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {items.map((item) => (
                <SongCard
                  key={item.id}
                  item={item}
                  exact
                  badge={
                    item.status === "draft" ? (
                      <Badge variant="secondary">{t("private")}</Badge>
                    ) : undefined
                  }
                />
              ))}
            </div>
            {list.hasNextPage && (
              <Button
                variant="secondary"
                className="mt-1 self-center"
                onClick={() => list.fetchNextPage()}
                disabled={list.isFetchingNextPage}
              >
                {t("more")}
              </Button>
            )}
          </>
        )}
      </Section>
    </div>
  );
}

const figure = (chunks: React.ReactNode) => (
  <span className="block font-semibold text-2xl text-foreground tabular-nums tracking-tight">
    {chunks}
  </span>
);

/** One of the profile's counts: the number over what it counts. */
function Figure({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}
