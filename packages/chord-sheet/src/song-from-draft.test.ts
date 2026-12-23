import { describe, expect, test } from "bun:test";

import { parse } from "./parse";
import { isSongPart, isSongRecording, type PartInstrument } from "./part";
import { parsePart } from "./part-source";
import type { TimeSignature } from "./rhythm";
import type { DraftNote, DraftTrack, ScoreDraft } from "./score-draft";
import { songFromDraft } from "./song-from-draft";
import { timeline } from "./timeline";
import { validate } from "./validate";

type Fixture = {
  time?: TimeSignature;
  /** Seconds of a beat. */
  beat?: number;
  /** Beats of every bar; the song's meter when only the number of bars is given. */
  bars: number | number[];
  /** Beats before the first downbeat. */
  pickup?: number;
  chords?: [from: number, to: number, chord: string, confidence?: number][];
  /** Phrases of `[beat, length in beats, word]`. */
  lyrics?: [at: number, length: number, text: string][][];
  sections?: [from: number, to: number, label: string][];
  tracks?: Partial<
    Record<PartInstrument, [at: number, length: number, pitch: number][]>
  >;
};

/** A draft on an even beat; all places are in beats from the first downbeat. */
function draft({
  time = "4/4",
  beat = 0.5,
  bars,
  pickup = 0,
  chords = [],
  lyrics = [],
  sections = [],
  tracks = {},
}: Fixture): ScoreDraft {
  const perBar = Number(time.split("/")[0]);
  const lengths =
    typeof bars === "number"
      ? Array.from({ length: bars }, () => perBar)
      : bars;
  const total = lengths.reduce((sum, length) => sum + length, pickup);
  const sec = (at: number) => (at + pickup) * beat;
  const span = (from: number, to: number) => ({
    start: sec(from),
    end: sec(to),
    startBeat: from + pickup,
    endBeat: to + pickup,
  });
  let at = pickup;
  return {
    version: 1,
    title: "Маяк",
    artist: "Никто",
    duration: total * beat,
    tempo: 60 / beat,
    timeSignature: time,
    key: "Am",
    beats: Array.from({ length: total + 1 }, (_, i) => i * beat),
    downbeats: lengths.map((length) => {
      at += length;
      return at - length;
    }),
    chords: chords.map(([from, to, chord, confidence = 0.9]) => ({
      ...span(from, to),
      chord,
      confidence,
    })),
    sections: sections.map(([from, to, label]) => ({
      ...span(from, to),
      label,
    })),
    lyrics: lyrics.map((words) => {
      const spans = words.map(([from, length, text]) => ({
        start: sec(from),
        end: sec(from + length),
        text,
      }));
      return {
        start: spans[0]?.start ?? 0,
        end: spans.at(-1)?.end ?? 0,
        text: words.map(([, , text]) => text).join(" "),
        words: spans,
      };
    }),
    language: "ru",
    tracks: Object.entries(tracks).map(([instrument, notes]): DraftTrack => ({
      id: instrument,
      name: instrument,
      instrument: instrument as PartInstrument,
      program: 25,
      notes: notes.map(([from, length, pitch]): DraftNote => ({
        ...span(from, from + length),
        pitch,
        velocity: 0.8,
      })),
    })),
    stems: {},
    warnings: [],
  };
}

const VERSE: Fixture = {
  bars: 4,
  chords: [
    [0, 4, "Am"],
    [4, 8, "F"],
    [8, 12, "C"],
    [12, 16, "G"],
  ],
};

/** The song has as many bars in its text as in every part and in the recording. */
function expectSameBars(input: ScoreDraft, exactBars = false) {
  const song = songFromDraft(input, { exactBars });
  const { doc, diagnostics } = parse(song.content);
  const events = timeline(doc, song.rhythms);
  const last = events.at(-1);
  const bars = song.recording.barStarts.length - 1;
  expect((last?.start ?? 0) + (last?.length ?? 0)).toBeCloseTo(bars, 6);
  for (const part of song.parts) {
    const read = parsePart(part);
    expect(read.diagnostics).toEqual([]);
    expect(read.block.playOrder).toHaveLength(bars);
    expect(isSongPart(part)).toBe(true);
  }
  expect(isSongRecording(song.recording)).toBe(true);
  expect(validate(doc, song.rhythms)).toEqual([]);
  expect(diagnostics).toEqual([]);
  return { song, bars };
}

describe("the text", () => {
  test("bars, chords before their words and a section", () => {
    const song = songFromDraft(
      draft({
        ...VERSE,
        sections: [[0, 16, "Куплет 1"]],
        lyrics: [
          [
            [0, 1, "Тихо"],
            [2, 1, "гаснет"],
            [4, 2, "свет"],
          ],
          [
            [8, 1, "Ветер"],
            [10, 1, "спит"],
            [12, 2, "вдали"],
          ],
        ],
      }),
    );
    expect(song.content).toBe(
      "[Куплет 1]\n|${Am}Тихо гаснет |${F}свет|\n|${C}Ветер спит |${G}вдали|",
    );
    expect(song.recording.barStarts).toEqual([0, 2, 4, 6, 8]);
  });

  test("a pickup is written before the chord of the bar it leads to", () => {
    const { content } = songFromDraft(
      draft({
        ...VERSE,
        lyrics: [
          [
            [3, 0.5, "И"],
            [3.5, 0.5, "снова"],
            [4, 1, "дождь"],
            [8, 2, "идёт"],
          ],
        ],
      }),
    );
    expect(content).toContain("|И снова ${F}дождь |${C}идёт |");
  });

  test("a chord goes inside of the word it changes on", () => {
    const { content } = songFromDraft(
      draft({
        bars: 1,
        chords: [
          [0, 2, "Am"],
          [2, 4, "G"],
        ],
        lyrics: [[[0, 4, "дорога"]]],
      }),
    );
    // до-ро-га: the third syllable is the first one after the change.
    expect(content).toBe("|${Am}доро${G}га|");
  });

  test("a word over the start of a section goes to it whole, before the chord", () => {
    const { content } = songFromDraft(
      draft({
        bars: 8,
        chords: [
          [0, 16, "Am"],
          [16, 32, "F"],
        ],
        sections: [
          [0, 16, "Куплет"],
          [16, 32, "Припев"],
        ],
        lyrics: [
          [
            [0, 2, "Твоя"],
            [4, 2, "большая"],
            [12, 2, "группа"],
            [14, 4, "крови"],
            [20, 2, "на"],
          ],
        ],
      }),
    );
    expect(content).toContain("группа|\n");
    expect(content).toContain("[Припев]\n|кро${F}ви |на");
  });

  /** A phrase whose start is sung before the second section, the rest in it. */
  const overTheEdge = (head: [number, number, string][]) =>
    songFromDraft(
      draft({
        bars: 8,
        chords: [
          [0, 16, "Dm"],
          [16, 32, "Am"],
        ],
        sections: [
          [0, 16, "Припев"],
          [16, 32, "Куплет"],
        ],
        lyrics: [
          [
            [0, 2, "Солнце"],
            [2, 2, "светит"],
          ],
          [...head, [16, 2, "тысячи"], [20, 2, "лет"]],
        ],
      }),
    ).content;

  test("a short start of a phrase goes over the start of a section with it", () => {
    const content = overTheEdge([
      [13, 1, "И"],
      [14, 2, "две"],
    ]);
    expect(content).toContain("[Куплет]\n|И две ${Am}ты");
    // The bar it was sung in stays, so bars still match the recording.
    expect(content.split("[Куплет]")[0]).not.toContain("две");
    expect(content.match(/\|(?=[^\n])/g)).toHaveLength(8);
  });

  test("a longer start of a phrase stays on its line", () => {
    expect(
      overTheEdge([
        [8, 2, "Перестали"],
        [13, 2, "и леса"],
      ]),
    ).toMatch(/леса.*\|\n\[Куплет\]\n\|\$\{Am\}ты/);
    expect(
      overTheEdge([
        [12, 2, "Удивительные"],
        [14, 2, "сорок"],
      ]),
    ).toMatch(/сорок.*\|\n\[Куплет\]\n\|\$\{Am\}ты/);
  });

  test("Latin letters that pass for Cyrillic ones become Cyrillic, English stays", () => {
    const { content } = songFromDraft(
      draft({
        bars: 2,
        chords: [[0, 8, "Am"]],
        lyrics: [
          [
            [0, 1, "Пеpемен"],
            [1, 1, "y"],
            [2, 1, "нас"],
            [2.5, 0.5, "Hа"],
            [3, 1, "VIPка"],
          ],
          [
            [4, 1, "Rock"],
            [5, 1, "a"],
            [6, 1, "cop"],
          ],
        ],
      }),
    );
    const words = content.replace(/\$\{[^}]*\}|\|/g, "");
    expect(words).toContain("Перемен у нас На VIPка");
    expect(words).toContain("Rock a cop");
  });

  test("a chord is held over a bar with words and repeated in a bar without", () => {
    const { content } = songFromDraft(
      draft({
        bars: 4,
        chords: [[0, 16, "Am"]],
        lyrics: [
          [
            [0, 1, "Раз"],
            [4, 1, "два"],
          ],
        ],
      }),
    );
    expect(content.replaceAll("\n", "")).toMatch(/^\|\$\{Am\}Раз \|два ?\|/);
    expect(content.match(/\$\{Am\}/g)).toHaveLength(3);
  });

  test("noise does not become five chords a bar", () => {
    const { content } = songFromDraft(
      draft({
        bars: 2,
        chords: [
          [0, 1, "Am"],
          [1, 1.5, "C", 0.3],
          [1.5, 3, "Am7", 0.5],
          [3, 4, "Am"],
          [4, 7.4, "F"],
          [7.4, 8, "C", 0.4],
        ],
      }),
    );
    expect(content).toBe("|${Am}|${F}|");
  });

  test("a chord held too long gives way to what the guitar plays", () => {
    const strum = (from: number, to: number, pitches: number[]) =>
      Array.from({ length: to - from }, (_, i) =>
        pitches.map((pitch): [number, number, number] => [from + i, 1, pitch]),
      ).flat();
    const c = [48, 52, 55, 60];
    const g = [43, 47, 50, 55];
    const { content } = songFromDraft(
      draft({
        bars: 4,
        chords: [
          [0, 6, "C"],
          [6, 8, "G"],
          [8, 16, "C"],
        ],
        tracks: {
          guitar: [
            ...strum(0, 6, c),
            ...strum(6, 8, g),
            ...strum(8, 12, g),
            ...strum(12, 14, c),
            ...strum(14, 16, g),
          ],
        },
      }),
    );
    expect(content).toContain("|${C}|${C} ${G}|${G}|${C} ${G}|");
  });

  test("a chord that comes early waits for its bar", () => {
    const { content } = songFromDraft(
      draft({
        bars: 2,
        chords: [
          [0, 3.5, "Am"],
          [3.5, 8, "F"],
        ],
      }),
    );
    expect(content).toBe("|${Am}|${F}|");
  });

  test("drums alone have no chord; notes without chords outline one", () => {
    const { song } = expectSameBars(
      draft({
        bars: 2,
        tracks: {
          drums: [
            [0, 1, 36],
            [2, 1, 38],
          ],
          guitar: [
            [4, 4, 45],
            [4, 4, 52],
            [4, 4, 57],
            [4, 4, 60],
          ],
        },
      }),
    );
    expect(song.content).toBe("|${N.C.}|${Am}|");
  });

  test("chords are written as they are played: behind the capo, on a guitar tuned down", () => {
    const input = draft({ bars: 1, chords: [[0, 4, "F#m"]] });
    expect(songFromDraft(input, { capo: 2 }).content).toBe("|${Em}|");
    const down = songFromDraft(input, { capo: 0, tuning: "half-step-down" });
    expect(down.content).toBe("|${Gm}|");
  });

  test("lyrics cannot break the markup", () => {
    const { content } = songFromDraft(
      draft({
        ...VERSE,
        lyrics: [
          [
            [0, 1, "a|b${C}"],
            [1, 1, "@B"],
            [2, 1, "[x]"],
          ],
        ],
      }),
    );
    expect(parse(content).doc.sections[0]?.label).toBeNull();
    expect(content).toContain("abC B x");
  });
});

describe("bars", () => {
  test("silence around the song is left out", () => {
    const { song, bars } = expectSameBars(
      draft({ bars: 6, chords: [[8, 16, "Am"]] }),
    );
    expect(bars).toBe(2);
    expect(song.recording.barStarts).toEqual([4, 6, 8]);
  });

  test("notes before the first downbeat make a full bar with a rest", () => {
    const { song, bars } = expectSameBars(
      draft({
        ...VERSE,
        pickup: 1,
        tracks: {
          bass: [
            [-1, 1, 33],
            [0, 4, 28],
          ],
        },
      }),
    );
    expect(bars).toBe(5);
    const bass = parsePart(song.parts[0] as never).block;
    expect(
      bass.bars[0]?.beats.map((b) => [b.quarters, b.notes.length]),
    ).toEqual([
      [3, 0],
      [1, 1],
    ]);
  });

  test("an odd bar keeps its own time", () => {
    const { song } = expectSameBars(
      draft({
        bars: [4, 2, 4, 5, 4],
        chords: [[0, 19, "Am"]],
        tracks: {
          bass: [
            [0, 4, 33],
            [4, 2, 33],
            [6, 13, 33],
          ],
        },
      }),
    );
    expect(
      parsePart(song.parts[0] as never).block.bars.map((bar) => bar.time),
    ).toEqual([undefined, [2, 4], undefined, [5, 4], undefined]);
    expect(song.recording.barStarts).toEqual([0, 2, 3, 5, 7.5, 9.5]);
  });

  test("exactBars: a downbeat is a bar, whatever its length and silence", () => {
    const { bars } = expectSameBars(
      draft({ bars: [4, 1, 9, 4, 2], chords: [[4, 6, "Am"]] }),
      true,
    );
    expect(bars).toBe(5);
  });

  test("any draft keeps the text, the parts and the recording together", () => {
    let state = 7;
    const random = (max: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * max);
    };
    const names = ["Am", "F", "C", "G7", "Dm/F", "E5", "Bbmaj7", "xx"];
    for (let round = 0; round < 150; round++) {
      const time = (["4/4", "3/4", "6/8"] as const)[random(3)] ?? "4/4";
      const perBar = Number(time.split("/")[0]);
      const bars = Array.from({ length: 1 + random(24) }, () =>
        random(6) === 0 ? 1 + random(perBar * 3) : perBar,
      );
      const total = bars.reduce((sum, length) => sum + length, 0);
      const places = (count: number, step: number) =>
        Array.from({ length: count }, () => random(total * step) / step);
      const notes = (count: number, low: number, high: number) =>
        places(count, [4, 3, 100][random(3)] ?? 4).map(
          (at): [number, number, number] => [
            at,
            0.1 + random(24) / 4,
            low + random(high - low),
          ],
        );
      const input = draft({
        time,
        beat: 0.3 + random(60) / 100,
        bars,
        pickup: random(perBar + 2),
        chords: places(random(20), 4)
          .sort((a, b) => a - b)
          .map((at) => [
            at,
            at + 1 + random(8),
            names[random(names.length)] ?? "C",
            random(100) / 100,
          ]),
        lyrics: Array.from({ length: random(8) }, () => {
          let at = random(total);
          return Array.from(
            { length: 1 + random(9) },
            (): [number, number, string] => {
              at += random(12) / 8;
              return [
                at,
                random(20) / 10,
                ["а", "облако", "I'm,", "—"][random(4)] ?? "",
              ];
            },
          );
        }),
        sections: places(random(5), 2).map((at, i) => [
          at,
          total,
          `Часть ${i}`,
        ]),
        tracks: {
          guitar: notes(random(120), 30, 95),
          bass: notes(random(60), 22, 60),
          piano: notes(random(80), 20, 108),
          vocals: notes(random(50), 45, 80),
          drums: notes(random(120), 27, 60),
        },
      });
      expectSameBars(input);
      expect(expectSameBars(input, true).bars).toBe(input.downbeats.length);
    }
  });
});
