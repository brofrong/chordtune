import { parseRig, type Rig, RigError } from "@chordtune/audio/rig";
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";

import type { Database } from "../db";
import { rig, user } from "../db/schema";

export const MAX_RIGS = 200;
/** A device whose clock runs ahead must not keep its copy on top for ever. */
const MAX_AHEAD_MS = 60_000;

export type SavedRig = {
  id: string;
  name: string;
  rig: Rig;
  updatedAt: number;
};

export async function listRigs(
  db: Database,
  userId: string,
): Promise<SavedRig[]> {
  const rows = await db
    .select()
    .from(rig)
    .where(eq(rig.userId, userId))
    .orderBy(desc(rig.updatedAt), rig.id);
  return rows.map(({ id, name, rig: saved, updatedAt }) => ({
    id,
    name,
    rig: saved,
    updatedAt: updatedAt.getTime(),
  }));
}

/** Creates or replaces a tone; an older copy than the saved one changes nothing. */
export async function saveRig(
  db: Database,
  userId: string,
  input: { id: string; name: string; rig: unknown; updatedAt: number },
  now = Date.now(),
) {
  let checked: Rig;
  try {
    checked = parseRig(input.rig);
  } catch (error) {
    if (!(error instanceof RigError)) throw error;
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  }
  const values = {
    name: input.name,
    rig: checked,
    updatedAt: new Date(Math.min(input.updatedAt, now + MAX_AHEAD_MS)),
  };
  await db.transaction(async (tx) => {
    // Two devices saving at once must not both take the last place.
    await tx.select().from(user).where(eq(user.id, userId)).for("update");
    const [existing] = await tx.select().from(rig).where(eq(rig.id, input.id));
    if (existing && existing.userId !== userId) {
      throw new TRPCError({ code: "FORBIDDEN" });
    }
    if (existing) {
      if (existing.updatedAt <= values.updatedAt) {
        await tx.update(rig).set(values).where(eq(rig.id, input.id));
      }
      return;
    }
    if ((await tx.$count(rig, eq(rig.userId, userId))) >= MAX_RIGS) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "too-many-rigs" });
    }
    await tx.insert(rig).values({ id: input.id, userId, ...values });
  });
}

export async function removeRig(db: Database, userId: string, id: string) {
  await db.delete(rig).where(and(eq(rig.id, id), eq(rig.userId, userId)));
}
