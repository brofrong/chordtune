import type { CollectionId } from "@/features/songs/use-catalog";
import type { RouterInputs } from "@/lib/trpc";

export type Genre = NonNullable<RouterInputs["artists"]["list"]["genre"]>;

// The API's lists by hand: its code can't be loaded here, but the compiler checks nothing is missing.
const GENRE_IDS: Record<Genre, true> = {
  "russian-rock": true,
  rock: true,
  punk: true,
  metal: true,
  alternative: true,
  indie: true,
  bard: true,
  folk: true,
  chanson: true,
  pop: true,
  rap: true,
  electronic: true,
  blues: true,
  jazz: true,
  country: true,
  reggae: true,
  classical: true,
};
const EDITORIAL_IDS: Record<Exclude<CollectionId, Genre>, true> = {
  campfire: true,
  beginners: true,
  "three-chords": true,
};

export const GENRES = Object.keys(GENRE_IDS) as Genre[];
export const EDITORIAL = Object.keys(EDITORIAL_IDS) as Exclude<
  CollectionId,
  Genre
>[];
export const COLLECTIONS: CollectionId[] = [...EDITORIAL, ...GENRES];

export const isEditorial = (
  id: CollectionId,
): id is Exclude<CollectionId, Genre> => id in EDITORIAL_IDS;
