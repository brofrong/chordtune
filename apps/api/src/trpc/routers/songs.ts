import { isChord } from "@chordtune/chord-sheet";
import { z } from "zod";

import { artistsPage, collectionList } from "../../services/browse";
import {
  type CatalogFilters,
  chartPage,
  CHARTS,
  chordQuery,
  itemsById,
  PAGE_SIZE,
  songsWithChords,
} from "../../services/catalog";
import { COLLECTIONS } from "../../services/collections";
import { publicProcedure, router } from "../init";
import { fromSearch } from "./shared";

/** How many hits of a text search can be paged and filtered through. */
const MAX_HITS = 100;
const MAX_KNOWN_CHORDS = 100;
const TOP_ARTISTS = 12;

const filters = z
  .object({
    artistId: z.string().max(100),
    collection: z.enum(COLLECTIONS),
    easy: z.boolean(),
    noBarre: z.boolean(),
    tabs: z.boolean(),
    chords: z.array(z.string().max(16).refine(isChord)).max(MAX_KNOWN_CHORDS),
  })
  .partial();

const page = {
  filters: filters.default({}),
  /** `next` of the previous page. Named for tRPC's infinite queries. */
  cursor: z.number().int().min(0).max(10_000).nullish(),
};

export const songsRouter = router({
  searchByArtist: publicProcedure
    .input(z.object({ artistId: z.string(), q: z.string().max(200) }))
    .query(({ ctx, input }) =>
      fromSearch(() => ctx.search.searchSongs(input.artistId, input.q)),
    ),

  /** For installed apps from before `songs.chart`. */
  list: publicProcedure.query(async ({ ctx }) => {
    const { items } = await chartPage(ctx.db, { chart: "all" });
    return items;
  }),

  chart: publicProcedure
    .input(z.object({ chart: z.enum(CHARTS), ...page }))
    .query(({ ctx, input }) =>
      chartPage(ctx.db, {
        chart: input.chart,
        filters: input.filters,
        offset: input.cursor ?? 0,
      }),
    ),

  /**
   * Songs by title, artist or a line of lyrics; a query of nothing but chords finds the songs
   * playable with them, and then `chords` says how it was read.
   */
  search: publicProcedure
    .input(z.object({ q: z.string().trim().min(1).max(200), ...page }))
    .query(async ({ ctx, input }) => {
      const offset = input.cursor ?? 0;
      const chords = chordQuery(input.q);
      if (chords) {
        return {
          ...(await songsWithChords(ctx.db, {
            chords,
            filters: input.filters,
            offset,
          })),
          chords,
        };
      }
      const hits = await fromSearch(() =>
        ctx.search.search(input.q, MAX_HITS, input.filters.artistId),
      );
      const lines = new Map(hits.map((hit) => [hit.id, hit.line]));
      const found = await itemsById(
        ctx.db,
        hits.map((hit) => hit.id),
        input.filters satisfies CatalogFilters,
      );
      return {
        items: found
          .slice(offset, offset + PAGE_SIZE)
          .map((item) => ({ ...item, line: lines.get(item.id) })),
        next: found.length > offset + PAGE_SIZE ? offset + PAGE_SIZE : null,
        chords: null,
      };
    }),

  topArtists: publicProcedure.query(async ({ ctx }) => {
    const { items } = await artistsPage(ctx.db, {
      sort: "popular",
      locale: "ru",
      limit: TOP_ARTISTS,
    });
    return items;
  }),

  collections: publicProcedure.query(({ ctx }) => collectionList(ctx.db)),
});
