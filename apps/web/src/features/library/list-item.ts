import type { ArrangementListItem, ArrangementView } from "@/lib/trpc";

/** A song on the device as lists show it. */
export function toListItem(view: ArrangementView): ArrangementListItem {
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
