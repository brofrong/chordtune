export const isCapacitor = process.env.NEXT_PUBLIC_BUILD_TARGET === "capacitor";

type SongPlace = { id: string; artistSlug: string; songSlug: string };

/**
 * The song's address: a viewer with an arrangement of their own gets that one there. The static
 * Capacitor build cannot have per-song pages, so it reads the id from the query.
 */
export function songHref(song: SongPlace, capacitor = isCapacitor) {
  return capacitor
    ? { pathname: "/song", query: { id: song.id } }
    : `/songs/${song.artistSlug}/${song.songSlug}`;
}

/** This very arrangement, whichever the song's address opens. */
export function versionHref(song: SongPlace, capacitor = isCapacitor) {
  return capacitor
    ? { pathname: "/song", query: { v: song.id } }
    : {
        pathname: `/songs/${song.artistSlug}/${song.songSlug}`,
        query: { v: song.id },
      };
}

/** Like `songHref`: the static build has one artist page that reads the slug from the query. */
export function artistHref(artist: { slug: string }, capacitor = isCapacitor) {
  return capacitor
    ? { pathname: "/artist", query: { slug: artist.slug } }
    : `/artists/${artist.slug}`;
}

export function wikipediaUrl({ lang, title }: { lang: string; title: string }) {
  return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`;
}
