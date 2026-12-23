import { sql } from "drizzle-orm";

import { protectedProcedure, publicProcedure, router } from "./init";
import { arrangementsRouter } from "./routers/arrangements";
import { artistsRouter } from "./routers/artists";
import { authRouter } from "./routers/auth";
import { libraryRouter } from "./routers/library";
import { profileRouter } from "./routers/profile";
import { rigsRouter } from "./routers/rigs";
import { searchRouter } from "./routers/search";
import { songsRouter } from "./routers/songs";
import { transcriptionsRouter } from "./routers/transcriptions";

export const appRouter = router({
  health: publicProcedure.query(async ({ ctx }) => {
    await ctx.db.execute(sql`select 1`);
    return { ok: true as const, time: new Date() };
  }),
  me: protectedProcedure.query(({ ctx }) => ctx.session.user),
  auth: authRouter,
  artists: artistsRouter,
  songs: songsRouter,
  transcriptions: transcriptionsRouter,
  search: searchRouter,
  arrangements: arrangementsRouter,
  library: libraryRouter,
  profile: profileRouter,
  rigs: rigsRouter,
});

export type AppRouter = typeof appRouter;
