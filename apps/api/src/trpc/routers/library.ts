import {
  likedArrangements,
  myArrangements,
  savedArrangements,
  savedIndex,
} from "../../services/arrangements";
import { recentlyPlayed } from "../../services/catalog";
import { protectedProcedure, router } from "../init";

/** The «Моё» tab and what a device needs to keep its copies of the saved songs fresh. */
export const libraryRouter = router({
  /** Whole songs. For installed apps from before `savedIndex`. */
  saved: protectedProcedure.query(({ ctx }) =>
    savedArrangements(ctx.db, ctx.session.user.id),
  ),
  savedIndex: protectedProcedure.query(({ ctx }) =>
    savedIndex(ctx.db, ctx.session.user.id),
  ),
  recent: protectedProcedure.query(({ ctx }) =>
    recentlyPlayed(ctx.db, ctx.session.user.id),
  ),
  liked: protectedProcedure.query(({ ctx }) =>
    likedArrangements(ctx.db, ctx.session.user.id),
  ),
  mine: protectedProcedure.query(({ ctx }) =>
    myArrangements(ctx.db, ctx.session.user.id),
  ),
});
