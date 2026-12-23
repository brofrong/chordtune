import { describe, expect, test } from "bun:test";

import type { SongPart } from "./part";
import type { Rhythm, Step } from "./rhythm";
import { RHYTHM_PRESETS } from "./rhythm-presets";
import { parseSong, serializeSong, type SongText } from "./song-text";

const EMPTY: SongText = {
  title: "",
  artist: "",
  key: null,
  capo: null,
  tempo: null,
  tuning: "standard",
  notes: "",
  content: "",
  rhythms: [],
  voicings: {},
  parts: [],
  recording: null,
};

const GUITAR: SongPart = {
  id: "guitar",
  name: "Гитара",
  instrument: "guitar",
  program: 25,
  strings: [40, 45, 50, 55, 59, 64],
  capo: 0,
  volume: 0.8,
  pan: 0,
  preset: null,
  source: ":4 0.6 2.5 2.4 1.3 |\nr.1 |",
};

const FULL: SongText = {
  title: "Маяк",
  artist: "Никто",
  key: "Am",
  capo: 2,
  tempo: 96,
  tuning: "drop-d",
  notes: "Тихо в куплете.\n\nГромко в припеве.",
  content:
    "[Куплет] @A\n|${Am}Тихо гаснет |${F}свет|\n\n[Соло] @B 110bpm\n{start_of_alphatex}\n:8 0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 |\n{end_of_alphatex}",
  rhythms: [
    {
      key: "A",
      name: "Свой бой",
      kind: "strum",
      time: "4/4",
      steps: [
        { stroke: "D", accent: true },
        null,
        { stroke: "d" },
        { stroke: "U" },
      ],
    },
    {
      key: "B",
      name: "Щипок",
      kind: "pick",
      time: "3/4",
      steps: [{ strings: ["B"] }, { strings: [1, 2, 3] }, { strings: ["B'"] }],
    },
  ],
  voicings: { Fmaj7: [null, null, 3, 2, 1, 0], "C/G": [3, 3, 2, 0, 1, 0] },
  parts: [
    { ...GUITAR, strings: [38, 45, 50, 55, 59, 64] },
    {
      ...GUITAR,
      id: "solo",
      name: "Соло",
      program: 29,
      capo: 3,
      volume: 0.65,
      pan: -0.4,
      preset: "crunch",
      strings: [40, 45, 50, 55, 59, 64],
    },
    {
      ...GUITAR,
      id: "drums",
      name: "Ударные",
      instrument: "drums",
      program: 0,
      strings: [],
      source: ":8 (bd hh) hh (sn hh) hh (bd hh) hh (sn hh) oh |\nbd.1 |",
    },
  ],
  recording: {
    transcriptionId: "tr_1",
    youtubeId: "abcdefghijk",
    barStarts: [0.5, 3, 5.512],
  },
};

describe("serializeSong", () => {
  test("reads as a person would write it", () => {
    expect(serializeSong(FULL)).toBe(
      [
        "{title: Маяк}",
        "{artist: Никто}",
        "{key: Am}",
        "{capo: 2}",
        "{tempo: 96}",
        "{tuning: drop-d}",
        "{rhythm A: Свой бой; бой; 4/4; >↓ · ⇣ ↑}",
        "{rhythm B: Щипок; перебор; 3/4; Б 123 Б'}",
        "{shape Fmaj7: x x 3 2 1 0}",
        "{shape C/G: 3 3 2 0 1 0}",
        "",
        "{start_of_notes}",
        "Тихо в куплете.",
        "",
        "Громко в припеве.",
        "{end_of_notes}",
        "",
        "[Куплет] @A",
        "|${Am}Тихо гаснет |${F}свет|",
        "",
        "[Соло] @B 110bpm",
        "{start_of_alphatex}",
        ":8 0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 |",
        "{end_of_alphatex}",
        "",
        "{start_of_part: guitar}",
        "name: Гитара",
        "instrument: guitar",
        "",
        ":4 0.6 2.5 2.4 1.3 |",
        "r.1 |",
        "{end_of_part}",
        "",
        "{start_of_part: solo}",
        "name: Соло",
        "instrument: guitar",
        "program: 29",
        "strings: e2 a2 d3 g3 b3 e4",
        "capo: 3",
        "volume: 0.65",
        "pan: -0.4",
        "preset: crunch",
        "",
        ":4 0.6 2.5 2.4 1.3 |",
        "r.1 |",
        "{end_of_part}",
        "",
        "{start_of_part: drums}",
        "name: Ударные",
        "instrument: drums",
        "",
        ":8 (bd hh) hh (sn hh) hh (bd hh) hh (sn hh) oh |",
        "bd.1 |",
        "{end_of_part}",
        "",
        "{start_of_recording}",
        "youtube: abcdefghijk",
        "transcription: tr_1",
        "0.5 3 5.512",
        "{end_of_recording}",
        "",
      ].join("\n"),
    );
  });

  test("a song reads back the same", () => {
    expect(parseSong(serializeSong(FULL))).toEqual({
      song: FULL,
      diagnostics: [],
    });
    expect(parseSong(serializeSong(EMPTY)).song).toEqual(EMPTY);
  });

  test("any song reads back the same", () => {
    let state = 11;
    const random = (max: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * max);
    };
    const pick = <T>(list: readonly T[]): T => list[random(list.length)] as T;
    const step = (kind: Rhythm["kind"]): Step =>
      random(4) === 0
        ? null
        : {
            ...(kind === "strum"
              ? { stroke: pick(["D", "U", "d", "u", "x"] as const) }
              : {
                  strings: pick([["B"], ["B'"], [1, 2], [6]] as const).slice(),
                }),
            ...(random(3) === 0 && { accent: true }),
          };
    for (let round = 0; round < 200; round++) {
      const kind = pick(["strum", "pick"] as const);
      const song: SongText = {
        ...EMPTY,
        title: pick(["", "Песня: часть {2}", "Song"]),
        artist: pick(["", "Кто-то"]),
        capo: pick([null, 0, 5]),
        tempo: pick([null, 60, 180]),
        key: pick([null, "F#m"]),
        tuning: pick(["standard", "half-step-down"] as const),
        notes: pick(["", "одна строка", "две\nстроки", "{скобки}"]),
        content: pick([
          "",
          "{source: книга}\n|${Am}а|",
          "просто текст: с двоеточием\n\nещё",
          "{start_of_tab}\n{title: не заголовок}\ne|--0--|\n{end_of_tab}\n${C}",
        ]),
        rhythms: Array.from({ length: random(4) }, (_, i) => ({
          key: "ABCD".charAt(i),
          name: pick(["Бой", "Шестёрка", "мой"]),
          kind,
          time: pick(["4/4", "3/4", "6/8"] as const),
          steps: [
            ...Array.from({ length: random(8) }, () => step(kind)),
            kind === "strum"
              ? { stroke: "D" as const }
              : { strings: ["B" as const] },
          ],
        })),
        parts: Array.from({ length: random(4) }, (_, i) => ({
          ...GUITAR,
          id: `part-${i}`,
          name: pick(["Гитара", "Бас: левый"]),
          instrument: pick(["guitar", "bass", "piano"] as const),
          strings: pick([[], [28, 33, 38, 43], [40, 45, 50, 55, 59, 64]]),
          volume: random(101) / 100,
          pan: random(3) - 1,
          source: pick([
            "",
            "\n:4 r r r r |",
            "name: ловушка",
            "r.1 |\n\nr.1 |",
          ]),
        })),
        recording: pick([
          null,
          { transcriptionId: null, youtubeId: null, barStarts: [] },
          {
            transcriptionId: null,
            youtubeId: "a_b-c_d-e_f",
            barStarts: Array.from({ length: 20 }, (_, i) => i * 2.125),
          },
        ]),
      };
      expect(parseSong(serializeSong(song)).song).toEqual(song);
    }
  });
});

describe("parseSong", () => {
  test("by hand: Russian names, a known pattern, links, no blank lines", () => {
    const { song, diagnostics } = parseSong(
      [
        "{Название: Маяк}",
        "{исполнитель: Никто}",
        "{каподастр: 2 лад}",
        "{темп: 96 bpm}",
        "{строй: Drop D}",
        "{бой: шестерка}",
        "{rhythm: D - D U | - U D U}",
        "{перебор: Б 3 2 3}",
        "{shape Hm: x24432}",
        "${Am}Тихо",
        "{start_of_part: Барабаны}",
        "bd.4 sn bd sn |",
        "{end_of_part}",
        "{start_of_part: Соло-гитара}",
        "громкость: 0,5",
        "0.6.1 |",
        "{end_of_part}",
        "{start_of_recording}",
        "youtube: https://www.youtube.com/watch?v=abcdefghijk&t=10",
        "0, 2.5",
        "{end_of_recording}",
      ].join("\r\n"),
    );
    expect(diagnostics).toEqual([]);
    expect(song).toMatchObject({
      title: "Маяк",
      artist: "Никто",
      capo: 2,
      tempo: 96,
      tuning: "drop-d",
      content: "${Am}Тихо",
      voicings: { Bm: [null, 2, 4, 4, 3, 2] },
      recording: { youtubeId: "abcdefghijk", barStarts: [0, 2.5] },
    });
    const six = RHYTHM_PRESETS.find((preset) => preset.id === "six");
    expect(song.rhythms.map((r) => [r.key, r.kind, r.steps.length])).toEqual([
      ["A", "strum", 8],
      ["B", "strum", 8],
      ["C", "pick", 8],
    ]);
    expect(song.rhythms[1]?.steps).toEqual(six?.steps as Step[]);
    expect(song.parts).toMatchObject([
      { id: "drums", instrument: "drums", strings: [] },
      {
        instrument: "guitar",
        volume: 0.5,
        strings: [38, 45, 50, 55, 59, 64],
      },
    ]);
  });

  test("any text is a song", () => {
    const { song } = parseSong("Просто слова\n\nи ещё");
    expect(song).toEqual({ ...EMPTY, content: "Просто слова\n\nи ещё" });
  });

  test("problems point at the line of the file", () => {
    const { diagnostics } = parseSong(
      [
        "{tempo: быстро}",
        "{rhythm A: шестёрка}",
        "",
        "${Am}а ${нет}б",
        "[Припев] @Z",
        "",
        "{start_of_part: bass}",
        "цвет: синий",
        "",
        "3.4.1 |",
        "3.9.1 |",
        "{end_of_part}",
        "{start_of_recording}",
        "5 3",
        "{end_of_recording}",
      ].join("\n"),
    );
    expect(diagnostics.map(({ line, message }) => [line, message])).toEqual([
      [1, "Tempo must be 30–300: быстро"],
      [4, "Not a chord: нет"],
      [5, "Unknown rhythm: Z"],
      [8, "Unknown field: цвет"],
      [11, "String must be 1–4: 3.9.1"],
      [13, "Bar times must be seconds that grow"],
    ]);
  });

  test("never throws", () => {
    for (const source of [
      "{start_of_part}",
      "{start_of_part: x}\nname:",
      "{start_of_recording}",
      "{rhythm}",
      "{rhythm A:}",
      "{rhythm 1: D}",
      "{shape: x}",
      "{capo: 99}",
      "{start_of_notes}\n{start_of_tab}",
      "{:}",
      "\uFEFF{title: a}",
    ]) {
      expect(() => parseSong(source)).not.toThrow();
    }
  });

  test("every example of SYNTAX.md reads without a complaint", async () => {
    const text = await Bun.file(
      new URL("../SYNTAX.md", import.meta.url),
    ).text();
    const examples = [...text.matchAll(/^```\n([\s\S]*?)^```$/gm)].map(
      (match) => match[1] ?? "",
    );
    expect(examples.length).toBeGreaterThan(5);
    for (const example of examples) {
      expect(parseSong(example).diagnostics).toEqual([]);
    }
  });
});
