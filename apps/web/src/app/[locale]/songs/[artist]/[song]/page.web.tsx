import { TRPCClientError } from "@trpc/client";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";

import { SongByAddress } from "@/features/song/song-by-id";
import { SongView } from "@/features/song/song-view";
import { resolveLocale } from "@/i18n/params";
import { viewerTrpc } from "@/lib/trpc-server";

// Route types are generated for `page.tsx` only, so the params of this web-only page are typed by hand.
type SongPageProps = {
  params: Promise<{ locale: string; artist: string; song: string }>;
  /** `v`: this very arrangement, not the one the viewer would get. */
  searchParams: Promise<{ v?: string | string[] }>;
};

/** Null when there is no such song, undefined when the API could not tell. */
const loadSong = cache(
  async (artistSlug: string, songSlug: string, version?: string) => {
    try {
      return await viewerTrpc(
        (await headers()).get("cookie"),
      ).arrangements.bySlug.query({ artistSlug, songSlug, version });
    } catch (error) {
      return error instanceof TRPCClientError &&
        error.data?.code === "NOT_FOUND"
        ? null
        : undefined;
    }
  },
);

const versionOf = async (params: SongPageProps["searchParams"]) =>
  [(await params).v].flat()[0];

export async function generateMetadata({
  params,
  searchParams,
}: SongPageProps): Promise<Metadata> {
  const { artist, song } = await params;
  const arrangement = await loadSong(
    artist,
    song,
    await versionOf(searchParams),
  );
  return arrangement
    ? { title: `${arrangement.song.title} — ${arrangement.artist.name}` }
    : {};
}

export default async function SongPage({
  params,
  searchParams,
}: SongPageProps) {
  await resolveLocale(params);
  const { artist, song } = await params;
  const version = await versionOf(searchParams);
  const arrangement = await loadSong(artist, song, version);
  if (arrangement === null) {
    notFound();
  }
  if (!arrangement) {
    return (
      <SongByAddress
        address={version ? { id: version, exact: true } : { artist, song }}
      />
    );
  }
  // Keyed by id: speed (`useState` in SongView) must reset when navigating to a different song.
  return <SongView key={arrangement.id} arrangement={arrangement} />;
}
