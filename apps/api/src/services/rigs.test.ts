import { beforeEach, describe, expect, test } from "bun:test";

import { parseRig } from "@chordtune/audio/rig";

import type { Database } from "../db";
import { createTestDb, createUser } from "../test/db";
import { listRigs, MAX_RIGS, removeRig, saveRig } from "./rigs";

let db: Database;
let alice: string;
let bob: string;
const rig = parseRig({
  version: 1,
  tempo: 90,
  chain: [{ id: "amp", type: "amp", params: { voice: "british", gain: 6 } }],
});

const tone = (id: string, updatedAt: number, name = id) => ({
  id,
  name,
  rig,
  updatedAt,
});

beforeEach(async () => {
  db = await createTestDb();
  alice = await createUser(db, "alice");
  bob = await createUser(db, "bob");
});

describe("rigs", () => {
  test("are saved, listed newest first and removed", async () => {
    await saveRig(db, alice, tone("first-one", 1000));
    await saveRig(db, alice, tone("second-one", 2000));
    expect((await listRigs(db, alice)).map(({ id }) => id)).toEqual([
      "second-one",
      "first-one",
    ]);
    expect((await listRigs(db, alice))[0]?.rig).toEqual(rig);
    expect(await listRigs(db, bob)).toEqual([]);
    await removeRig(db, alice, "first-one");
    expect(await listRigs(db, alice)).toHaveLength(1);
  });

  test("the newer copy wins whatever the order it arrives in", async () => {
    await saveRig(db, alice, tone("tone-0001", 2000, "New"));
    await saveRig(db, alice, tone("tone-0001", 1000, "Old"));
    expect((await listRigs(db, alice))[0]?.name).toBe("New");
    await saveRig(db, alice, tone("tone-0001", 3000, "Newest"));
    expect((await listRigs(db, alice))[0]?.name).toBe("Newest");
  });

  test("a clock that runs ahead is brought back", async () => {
    await saveRig(db, alice, tone("tone-0001", 9e12), 1_000_000);
    expect((await listRigs(db, alice))[0]?.updatedAt).toBe(1_060_000);
  });

  test("another user's tone can be neither replaced nor removed", async () => {
    await saveRig(db, alice, tone("tone-0001", 1000));
    await expect(
      saveRig(db, bob, tone("tone-0001", 2000)),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await removeRig(db, bob, "tone-0001");
    expect(await listRigs(db, alice)).toHaveLength(1);
  });

  test("what is not a rig is refused", async () => {
    await expect(
      saveRig(db, alice, { ...tone("tone-0001", 1), rig: { version: 9 } }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("there is a limit", async () => {
    for (let i = 0; i < MAX_RIGS; i++) {
      await saveRig(db, alice, tone(`tone-${1000 + i}`, i));
    }
    await expect(
      saveRig(db, alice, tone("one-more-tone", 1)),
    ).rejects.toMatchObject({
      message: "too-many-rigs",
    });
    // An existing one still can be changed.
    await saveRig(db, alice, tone("tone-1000", 5000, "Changed"));
    expect((await listRigs(db, alice))[0]?.name).toBe("Changed");
  });
});
