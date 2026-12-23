import { z } from "zod";

import { listRigs, removeRig, saveRig } from "../../services/rigs";
import { protectedProcedure, router } from "../init";

const id = z.string().min(8).max(64);

/** The player's own tones of the guitar processor. */
export const rigsRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    listRigs(ctx.db, ctx.session.user.id),
  ),

  save: protectedProcedure
    .input(
      z.object({
        id,
        name: z.string().trim().min(1).max(60),
        /** Checked by `parseRig`. */
        rig: z.unknown(),
        updatedAt: z.number().int().min(0),
      }),
    )
    .mutation(({ ctx, input }) => saveRig(ctx.db, ctx.session.user.id, input)),

  remove: protectedProcedure
    .input(z.object({ id }))
    .mutation(({ ctx, input }) =>
      removeRig(ctx.db, ctx.session.user.id, input.id),
    ),
});
