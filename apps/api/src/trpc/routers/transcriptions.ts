import { z } from "zod";

import { protectedProcedure, publicProcedure, router } from "../init";

const byId = z.object({ id: z.string() });

/** Recordings turned into songs. Files come through `POST /transcriptions`, not through here. */
export const transcriptionsRouter = router({
  /** What the import page may offer. */
  capabilities: publicProcedure.query(({ ctx }) =>
    ctx.transcriptions.capabilities(),
  ),

  createFromUrl: protectedProcedure
    .input(z.object({ url: z.string().trim().min(1).max(500) }))
    .mutation(({ ctx, input }) =>
      ctx.transcriptions.createFromUrl(ctx.session.user.id, input.url),
    ),

  list: protectedProcedure.query(({ ctx }) =>
    ctx.transcriptions.list(ctx.session.user.id),
  ),

  byId: protectedProcedure
    .input(byId)
    .query(({ ctx, input }) =>
      ctx.transcriptions.byId(ctx.session.user.id, input.id),
    ),

  remove: protectedProcedure
    .input(byId)
    .mutation(({ ctx, input }) =>
      ctx.transcriptions.remove(ctx.session.user.id, input.id),
    ),

  link: protectedProcedure
    .input(byId.extend({ arrangementId: z.string() }))
    .mutation(({ ctx, input }) =>
      ctx.transcriptions.link(
        ctx.session.user.id,
        input.id,
        input.arrangementId,
      ),
    ),
});
