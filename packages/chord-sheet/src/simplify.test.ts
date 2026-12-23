import { describe, expect, test } from "bun:test";

import { parse } from "./parse";
import type { SongPart } from "./part";
import type { Rhythm, TimeSignature } from "./rhythm";
import { serialize } from "./serialize";
import { simplifySong } from "./simplify";
import { timeline } from "./timeline";
import { validate } from "./validate";

const rhythm = (key: string, time: TimeSignature = "4/4"): Rhythm => ({
  key,
  name: key,
  kind: "pick",
  time,
  steps: [{ strings: ["B"] }],
});

const guitar = (source: string): SongPart => ({
  id: "guitar",
  name: "Гитара",
  instrument: "guitar",
  program: 25,
  strings: [40, 45, 50, 55, 59, 64],
  capo: 0,
  volume: 1,
  pan: 0,
  preset: null,
  source,
});

function simplify(
  content: string,
  {
    capo = 0,
    rhythms = [rhythm("A")],
    parts = [],
    tempo = 100,
  }: Partial<{
    capo: number;
    rhythms: Rhythm[];
    parts: SongPart[];
    tempo: number;
  }> = {},
) {
  const { doc } = parse(content);
  const result = simplifySong({ doc, rhythms, parts, capo, tempo });
  return { ...result, content: serialize(result.doc) };
}

const bars = (content: string, rhythms: Rhythm[]) => {
  const last = timeline(parse(content).doc, rhythms).at(-1);
  return (last?.start ?? 0) + (last?.length ?? 0);
};

describe("simplifySong", () => {
  test("plain chords, no more than two a bar, the held one only once", () => {
    const { content, capo } = simplify(
      "|${Am9}раз ${Am7/G}два |${Dsus4}три ${D}че|${D}тыре |${G}пять ${C}шесть ${Cmaj7}семь ${G/B}во|",
    );
    expect(capo).toBe(0);
    expect(content).toBe(
      "|${Am}раз два |${D}три че|тыре |${G}пять шесть ${C}семь во|",
    );
  });

  test("a chord without a third takes it from the song or its scale", () => {
    // G, C, D: A5 is Am in that scale; E5 is Em since the song plays Em elsewhere.
    expect(simplify("|${G}|${C}|${D}|${A5}|${E5}|${Em}|").content).toBe(
      "|${G}|${C}|${D}|${Am}|${Em}|${Em}|",
    );
  });

  test("hard shapes go behind a capo and sound the same", () => {
    const { content, capo } = simplify("|${Fm}|${C#}|${Ab}|${Eb}|");
    expect(capo).toBe(1);
    expect(content).toBe("|${Em}|${C}|${G}|${D}|");
  });

  test("starts from the capo the song has", () => {
    const { content, capo } = simplify("|${Bm}|${G}|${D}|${A}|", { capo: 2 });
    expect(capo).toBe(4);
    expect(content).toBe("|${Am}|${F}|${C}|${G}|");
  });

  test("H stays H", () => {
    const { content } = simplify("|${Em}|${H7}|${Hm7}|${Em}|${Em}|${G}|${G}|");
    expect(content).toBe("|${Em}|${H7}|${Hm}|${Em}|${Em}|${G}|${G}|");
  });

  test("one pattern for the song: marks of the others go", () => {
    const { content, rhythms } = simplify(
      "[Куплет] @A\n|${Am}а @B|${G}б|\n[Припев] @B 140bpm\n|${C}в|",
      { rhythms: [rhythm("A"), rhythm("B")] },
    );
    expect(rhythms.map((r) => [r.key, r.kind, r.time])).toEqual([
      ["A", "strum", "4/4"],
    ]);
    expect(content).toBe("[Куплет]\n|${Am}а |${G}б|\n[Припев] 140bpm\n|${C}в|");
  });

  test("a song in two times keeps a pattern for each", () => {
    const source = "[A] @A\n|${Am}|\n[B] @B\n|${G}|";
    const { rhythms, doc } = simplify(source, {
      rhythms: [rhythm("A"), rhythm("B", "3/4")],
    });
    expect(rhythms.map((r) => r.time)).toEqual(["4/4", "3/4"]);
    expect(
      timeline(doc, rhythms).map((e) => "rhythm" in e && e.rhythm),
    ).toEqual(["A", "B"]);
  });

  test("a riff becomes the chords it outlines, a tab for the eye goes", () => {
    const { content } = simplify(
      [
        "{start_of_tab}",
        "e|--0--|",
        "{end_of_tab}",
        "{start_of_alphatex}",
        ":8 0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 | 3.6 2.5 0.4 0.3 0.2 0.3 0.4 2.5 |",
        "{end_of_alphatex}",
        "|${C}слова|",
      ].join("\n"),
    );
    expect(content).toBe("|${Am}|${G}|\n|${C}слова|");
  });

  test("parts alone give the chords", () => {
    const { content, doc, rhythms } = simplify("", {
      parts: [guitar("(0.5 2.4 2.3 1.2).1 |\nr.1 |\n(3.5 2.4 0.3 1.2).1 |")],
    });
    expect(content).toBe("|${Am}|${Am}|${C}|");
    expect(bars(serialize(doc), rhythms)).toBe(3);
  });

  test("a song with nothing to simplify stays", () => {
    expect(simplify("просто слова").content).toBe("просто слова");
  });

  test("every bar stays in its place", () => {
    let state = 3;
    const random = (max: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * max);
    };
    const pick = (list: readonly string[]) => list[random(list.length)] ?? "";
    const names = "Am C/E F#m7b5 Gsus4 E7 Bb5 Dm7 N.C. Hm Ab add".split(" ");
    const block = [
      "{start_of_alphatex}",
      ":4 0.6 2.5 2.4 1.3 | 3.6.1",
      "{end_of_alphatex}",
    ];
    for (let round = 0; round < 300; round++) {
      const lines: string[] = [];
      for (let i = 0; i < 1 + random(6); i++) {
        const kind = random(6);
        if (kind === 0) {
          lines.push(...block);
        } else if (kind === 1) {
          lines.push(`\${${pick(names)}}раз \${${pick(names)}}два`);
        } else {
          const groups = Array.from(
            { length: 1 + random(5) },
            () =>
              Array.from(
                { length: random(5) },
                () =>
                  `${pick(["", " ", "ля "])}\${${pick(names)}}${pick(["", "ля"])}`,
              ).join("") || pick(["", "слова", "  "]),
          );
          lines.push(`|${groups.join("|")}|${random(4) === 0 ? "${x2}" : ""}`);
        }
      }
      const source = lines.join("\n");
      const result = simplify(source, { capo: random(5) });
      expect(bars(result.content, result.rhythms)).toBeCloseTo(
        bars(source, [rhythm("A")]),
        6,
      );
      expect(validate(result.doc, result.rhythms)).toEqual([]);
      for (const event of timeline(result.doc, result.rhythms)) {
        if (event.kind === "chord") {
          expect(event.length).toBeGreaterThanOrEqual(0.5 - 1e-9);
          expect(event.chord).toMatch(/^([A-H][#b]?(m|7)?|N\.C\.|add)$/);
        }
      }
    }
  });
});
