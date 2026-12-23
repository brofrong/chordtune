import { describe, expect, test } from "bun:test";

import { parse } from "@chordtune/chord-sheet";
import { eq } from "drizzle-orm";

import { arrangement } from "../db/schema";
import { noopSearch } from "../search";
import { createTestDb, createUser } from "../test/db";
import { saveArrangement } from "./save-arrangement";
import {
  backfillSummaries,
  summarizeSong,
  SUMMARY_VERSION,
} from "./song-summary";

function summary(
  chords: string,
  options: Partial<Parameters<typeof summarizeSong>[0]> = {},
) {
  const content = chords
    .split(" ")
    .filter(Boolean)
    .map((chord) => `\${${chord}}la `)
    .join("");
  return summarizeSong({
    doc: parse(content).doc,
    voicings: {},
    tuning: "standard",
    capo: null,
    tempo: null,
    parts: [],
    ...options,
  });
}

describe("summarizeSong", () => {
  test("open chords are easy", () => {
    expect(summary("Am C G Em D")).toMatchObject({
      level: 1,
      easy: true,
      barre: false,
    });
    expect(summary("E5 F#5 A5")).toMatchObject({ level: 1, barre: false });
  });

  test("a barre chord or two make it medium, more of them hard", () => {
    expect(summary("Am F C G")).toMatchObject({
      level: 2,
      easy: false,
      barre: true,
    });
    expect(summary("G B C Cm")).toMatchObject({ level: 2, barre: true });
    expect(summary("F#m G# C#m B A#m D#")).toMatchObject({ level: 3 });
  });

  test("barre chords a capo gets rid of count less", () => {
    // With a capo on the first fret these are Em, C, G and D.
    expect(summary("Fm C# G# D#").level).toBe(2);
  });

  test("speed and many chords make it harder", () => {
    expect(summary("Am C G Em D", { tempo: 170 }).level).toBe(2);
    expect(summary("Am C G Em D E A Dm").level).toBe(2);
  });

  test("the author's shape decides, not the usual one", () => {
    expect(
      summary("Am F", { voicings: { F: [null, null, 3, 2, 1, 1] } }).barre,
    ).toBe(false);
  });

  test("tabs in the text, instruments of the parts, nothing to say without chords", () => {
    const doc = parse("{start_of_tab}\ne|--0--|\nB|--1--|\n{end_of_tab}").doc;
    expect(
      summary("", {
        doc,
        parts: [
          { instrument: "guitar" },
          { instrument: "guitar" },
          { instrument: "drums" },
        ],
      }),
    ).toEqual({
      level: null,
      easy: false,
      barre: false,
      tabs: true,
      instruments: ["guitar", "drums"],
    });
  });
});

test("songs from before summaries get one, and keep the date of their last edit", async () => {
  const db = await createTestDb();
  const { id } = await saveArrangement(db, noopSearch, {
    authorId: await createUser(db, "alice"),
    input: {
      artist: { name: "LUMEN" },
      song: { title: "Гореть" },
      content: "${Am}la ${F}la",
      rhythms: [],
      capo: null,
      tempo: null,
      key: null,
      notes: "",
      tuning: "standard",
      voicings: {},
      zenMode: null,
    },
  });
  const updatedAt = new Date("2026-01-01T00:00:00Z");
  await db
    .update(arrangement)
    .set({ summaryVersion: 0, level: null, barre: false, updatedAt })
    .where(eq(arrangement.id, id));

  expect(await backfillSummaries(db)).toBe(1);
  expect(await backfillSummaries(db)).toBe(0);
  const [row] = await db.select().from(arrangement);
  expect(row).toMatchObject({
    level: 2,
    barre: true,
    summaryVersion: SUMMARY_VERSION,
    updatedAt,
  });
});
