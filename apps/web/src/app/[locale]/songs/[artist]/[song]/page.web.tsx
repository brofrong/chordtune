import { TRPCClientError } from "@trpc/client";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { SongByAddress } from "@/features/song/song-by-id";
import { SongView } from "@/features/song/song-view";
import { resolveLocale } from "@/i18n/params";
import { serverTrpc } from "@/lib/trpc-server";

// Route types are generated for `page.tsx` only, so the params of this web-only page are typed by hand.
type SongPageProps = {
  params: Promise<{ locale: string; artist: string; song: string }>;
};

/** Null when there is no such song, undefined when the API could not tell. */
const loadSong = cache(async (artistSlug: string, songSlug: string) => {
  try {
    return await serverTrpc.arrangements.bySlug.query({ artistSlug, songSlug });
  } catch (error) {
    return error instanceof TRPCClientError && error.data?.code === "NOT_FOUND"
      ? null
      : undefined;
  }
});

export async function generateMetadata({
  params,
}: SongPageProps): Promise<Metadata> {
  const { artist, song } = await params;
  const arrangement = await loadSong(artist, song);
  return arrangement
    ? { title: `${arrangement.song.title} — ${arrangement.artist.name}` }
    : {};
}

export default async function SongPage({ params }: SongPageProps) {
  await resolveLocale(params);
  const { artist, song } = await params;
  const arrangement = await loadSong(artist, song);
  if (arrangement === null) {
    notFound();
  }
  if (!arrangement) {
    return <SongByAddress address={{ artist, song }} />;
  }
  // Keyed by id: speed (`useState` in SongView) must reset when navigating to a different song.
  return <SongView key={arrangement.id} arrangement={arrangement} />;
}
