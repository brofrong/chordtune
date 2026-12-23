import {
  and,
  arrayContains,
  arrayOverlaps,
  eq,
  lte,
  not,
  type SQL,
  sql,
} from "drizzle-orm";

import { arrangement, artist } from "../db/schema";
import { type Genre, GENRES } from "./genres";

/** Collections that are not a genre; songs get into them by what they take to play. */
export const EDITORIAL = ["campfire", "beginners", "three-chords"] as const;
export const COLLECTIONS = [...EDITORIAL, ...GENRES] as const;
export type CollectionId = (typeof COLLECTIONS)[number];

const FEW_CHORDS = 3;
const BEGINNER_CHORDS = 5;
const CAMPFIRE_CHORDS = 6;
/** Nobody sings these around a fire. */
const NOT_CAMPFIRE: Genre[] = ["metal", "rap", "electronic", "classical"];

const chordCount = sql<number>`cardinality(${arrangement.chords})`;

/** Which songs a collection holds. Needs `arrangement` joined with its `artist`. */
export function inCollection(id: CollectionId): SQL | undefined {
  switch (id) {
    case "three-chords":
      return sql`${chordCount} between 1 and ${sql.raw(`${FEW_CHORDS}`)}`;
    case "beginners":
      return and(
        eq(arrangement.easy, true),
        eq(arrangement.level, 1),
        lte(chordCount, sql.raw(`${BEGINNER_CHORDS}`)),
      );
    case "campfire":
      return and(
        lte(arrangement.level, 2),
        lte(chordCount, sql.raw(`${CAMPFIRE_CHORDS}`)),
        not(arrayOverlaps(sql`coalesce(${artist.genres}, '{}')`, NOT_CAMPFIRE)),
      );
    default:
      return arrayContains(artist.genres, [id]);
  }
}
