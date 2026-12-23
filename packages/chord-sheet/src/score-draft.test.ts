import { describe, expect, test } from "bun:test";

import { isScoreDraft, type ScoreDraft } from "./score-draft";

const DRAFT: ScoreDraft = {
  version: 1,
  title: "Дождь",
  artist: null,
  duration: 4,
  tempo: 120,
  timeSignature: "4/4",
  key: "Am",
  beats: [0, 0.5, 1, 1.5, 2],
  downbeats: [0, 4],
  chords: [
    { start: 0, end: 2, startBeat: 0, endBeat: 4, chord: "Am", confidence: 1 },
  ],
  sections: [
    {
      start: 0,
      end: 2,
      startBeat: 0,
      endBeat: 4,
      label: "Куплет",
      kind: "verse",
    },
  ],
  lyrics: [
    {
      start: 0,
      end: 1,
      text: "Дождь",
      words: [{ start: 0, end: 1, text: "Дождь" }],
    },
  ],
  language: "ru",
  tracks: [
    {
      id: "bass",
      name: "Бас",
      instrument: "bass",
      program: 33,
      notes: [
        {
          start: 0,
          end: 1,
          startBeat: 0,
          endBeat: 2,
          pitch: 33,
          velocity: 0.8,
        },
      ],
    },
  ],
  stems: { bass: "bass.m4a" },
  warnings: [],
};

describe("isScoreDraft", () => {
  test("accepts a draft, with fields it does not know too", () => {
    expect(isScoreDraft(DRAFT)).toBe(true);
    expect(isScoreDraft({ ...DRAFT, tuningHint: 442 })).toBe(true);
    expect(isScoreDraft(JSON.parse(JSON.stringify(DRAFT)))).toBe(true);
  });

  test("refuses what the song cannot be built from", () => {
    const [track] = DRAFT.tracks;
    const [note] = track?.notes ?? [];
    for (const broken of [
      null,
      [],
      { ...DRAFT, version: 2 },
      { ...DRAFT, timeSignature: "5/4" },
      { ...DRAFT, beats: [1, 0] },
      { ...DRAFT, downbeats: [9] },
      { ...DRAFT, downbeats: [4, 0] },
      { ...DRAFT, tempo: Number.NaN },
      { ...DRAFT, chords: [{ chord: "Am" }] },
      { ...DRAFT, lyrics: [{ start: 0, end: 1, text: "а" }] },
      { ...DRAFT, tracks: [{ ...track, instrument: "kazoo" }] },
      { ...DRAFT, tracks: [{ ...track, notes: [{ ...note, pitch: 200 }] }] },
      { ...DRAFT, stems: { bass: 1 } },
    ]) {
      expect(isScoreDraft(broken)).toBe(false);
    }
  });
});
