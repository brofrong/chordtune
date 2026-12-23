import { z } from "zod";

import { itemsById } from "../../services/catalog";
import { publicProcedure, router } from "../init";
import { fromSearch } from "./shared";

export const searchRouter = router({
  /** For installed apps from before `songs.search`. */
  query: publicProcedure
    .input(z.object({ q: z.string().max(200) }))
    .query(async ({ ctx, input }) => {
      const hits = await fromSearch(() => ctx.search.search(input.q));
      return itemsById(
        ctx.db,
        hits.map((hit) => hit.id),
      );
    }),
});
