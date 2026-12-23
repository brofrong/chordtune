import { describe, expect, test } from "bun:test";

import type { PartInstrument, PartNotation } from "./part";
import { parsePart, partBeats, serializePart } from "./part-source";
import { drumName, parsePitch, pitchName } from "./pitch";
import type { TabBar, TabBeat, TabBlock, TabNote } from "./tab";

const PARTS: Record<
  PartNotation,
  { instrument: PartInstrument; strings: number[] }
> = {
  frets: { instrument: "guitar", strings: [40, 45, 50, 55, 59, 64] },
  pitches: { instrument: "piano", strings: [] },
  drums: { instrument: "drums", strings: [] },
};
const read = (notation: PartNotation, source: string) =>
  parsePart({ ...PARTS[notation], source });
const sounds = (notation: PartNotation, source: string) =>
  read(notation, source).block.bars.map((bar) =>
    bar.beats.map(
      (beat) =>
        beat.notes.map((n) => `${n.tie ? "-" : ""}${n.pitch}`).join("+") || "r",
    ),
  );

/** Small seeded generator, so a failure repeats. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
  return {
    chance: (p: number) => next() < p,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min)),
    pick: <T>(list: readonly T[]): T =>
      list[Math.floor(next() * list.length)] as T,
  };
}

const LENGTHS = { 3: 2 / 3, 5: 4 / 5, 6: 4 / 6 } as Record<number, number>;

function randomBlock(notation: PartNotation, seed: number): TabBlock {
  const rand = random(seed);
  const time = rand.pick<[number, number]>([
    [4, 4],
    [3, 4],
    [6, 8],
  ]);
  const last = new Map<number, number | "x">();
  let previous: TabNote[] = [];

  const note = (string: number): TabNote => {
    const effects = {
      ...(rand.chance(0.1) && { hammer: true as const }),
      ...(rand.chance(0.1) && { slide: true as const }),
      ...(rand.chance(0.1) && { bend: [0, 4, 2] }),
      ...(rand.chance(0.1) && { vibrato: true as const }),
    };
    if (notation !== "frets") {
      return {
        string: 0,
        fret: 0,
        tie: notation === "pitches" && rand.chance(0.2),
        effects,
        pitch: rand.int(0, 128),
      };
    }
    const held = last.get(string);
    const tie = held !== undefined && rand.chance(0.3);
    const fret = tie ? held : rand.chance(0.1) ? "x" : rand.int(0, 25);
    last.set(string, fret);
    return { string, fret, tie, effects };
  };
  const beat = (): TabBeat => {
    const duration = rand.pick([1, 2, 4, 8, 16, 32] as const);
    const dotted = rand.chance(0.2);
    const tuplet = rand.chance(0.2) ? rand.pick([3, 5, 6]) : null;
    let notes = Array.from({ length: rand.int(0, 5) }, (_, i) => note(i + 1));
    if (notation === "pitches" && previous.length > 0 && rand.chance(0.2)) {
      notes = previous.map((n) => ({ ...n, tie: true, effects: {} }));
    }
    previous = notes;
    return {
      quarters:
        (4 / duration) *
        (dotted ? 1.5 : 1) *
        (tuplet ? (LENGTHS[tuplet] ?? 1) : 1),
      duration,
      dotted,
      tuplet,
      notes,
      text: rand.chance(0.1) ? "тише {там} | (тут)" : null,
      syllable: null,
      palmMute: rand.chance(0.1),
      letRing: rand.chance(0.1),
    };
  };
  const bars = Array.from({ length: rand.int(1, 9) }, (): TabBar => {
    const odd = rand.chance(0.2);
    return {
      beats: Array.from({ length: rand.int(1, 9) }, beat),
      ...(odd && { time: [2, 4] as [number, number] }),
      repeatOpen: false,
      repeatClose: null,
    };
  });
  const sung = bars
    .flatMap((bar) => bar.beats)
    .filter((b) => b.notes.some((n) => !n.tie));
  for (const b of rand.chance(0.5) ? sung : []) {
    b.syllable = rand.pick(["ля", "за-", null, "Ну,"]);
  }
  return {
    tempo: rand.chance(0.3) ? 97 : null,
    time,
    bars,
    playOrder: bars.map((_, i) => i),
  };
}

describe("parsePart", () => {
  test("notes by name: sharps, flats, German h, octaves", () => {
    expect(
      sounds("pitches", ":8 c4 c#4 db4 Eb5 | h3 bb3 b3 c-1 cb4 b#3"),
    ).toEqual([
      ["60", "61", "61", "75"],
      ["59", "58", "59", "0", "59", "60"],
    ]);
  });

  test("chords and ties of a note, of a note in a chord and of the whole beat", () => {
    const { block, diagnostics } = read(
      "pitches",
      "(c4 e4 g4).4 -.8 -.8 (-c4 f4).4 -f4.4",
    );
    expect(diagnostics).toEqual([]);
    expect(
      block.bars[0]?.beats.map((b) => b.notes.map((n) => [n.pitch, n.tie])),
    ).toEqual([
      [
        [60, false],
        [64, false],
        [67, false],
      ],
      [
        [60, true],
        [64, true],
        [67, true],
      ],
      [
        [60, true],
        [64, true],
        [67, true],
      ],
      [
        [60, true],
        [65, false],
      ],
      [[65, true]],
    ]);
    expect(block.bars[0]?.beats[0]?.duration).toBe(4);
  });

  test("drums by name and by number", () => {
    const source = ":8 (bd hh) hh (sn hh) oh (bd cr) rd t1 56";
    expect(read("drums", source).diagnostics).toEqual([]);
    expect(sounds("drums", source)).toEqual([
      ["36+42", "42", "38+42", "46", "36+49", "51", "50", "56"],
    ]);
    expect(read("drums", "t2.4 t3 rim clap").diagnostics).toEqual([]);
  });

  test("as many strings as the part has", () => {
    const bass = {
      instrument: "bass" as const,
      strings: [28, 33, 38, 43],
      source: "3.4.2 3.5.2",
    };
    expect(parsePart(bass).diagnostics[0]?.message).toBe(
      "String must be 1–4: 3.5.2",
    );
    expect(
      parsePart({ ...bass, strings: [23, 28, 33, 38, 43] }).diagnostics,
    ).toEqual([]);
  });

  test("a time signature inside the part is for that bar on", () => {
    const { block, diagnostics } = read(
      "drums",
      "bd.1 |\n\\ts 2 4 bd.2 |\n\\ts 4 4 bd.1 |",
    );
    expect(diagnostics).toEqual([]);
    expect(block.time).toEqual([4, 4]);
    expect(block.bars.map((bar) => bar.time)).toEqual([
      undefined,
      [2, 4],
      undefined,
    ]);
  });

  test("what is not a note is reported at its place", () => {
    expect(
      read("pitches", "c4.1 |\nz4 i.4 c12 c4.1").diagnostics,
    ).toMatchObject([
      { line: 2, col: 1, message: "Not a note: z4" },
      { line: 2, col: 4, message: "Not a note: i.4" },
      { line: 2, col: 8, message: "Not a note: c12" },
    ]);
    expect(read("drums", "-bd foo 200").diagnostics).toHaveLength(3);
    expect(read("pitches", "-.4").diagnostics[0]?.message).toBe(
      "Nothing to tie",
    );
  });

  test("five minutes of sixteenth notes take a moment", () => {
    const bar = `:16 ${"(c4 e4 g4) ".repeat(16)}|`;
    const source = Array.from({ length: 160 }, () => bar).join("\n");
    const began = performance.now();
    const { block, diagnostics } = read("pitches", source);
    expect(performance.now() - began).toBeLessThan(300);
    expect(block.bars).toHaveLength(160);
    expect(diagnostics).toEqual([]);
  });
});

describe("serializePart", () => {
  test("one bar a line, with the common duration first", () => {
    const source =
      ':8 0.5 2.5{h} 3.5 (0.4 2.3{v}) -.4.2 |\n\\ts 2 4 3.3.2{d txt "громче"} |';
    const { block } = read("frets", source);
    expect(serializePart(block, "frets")).toBe(source);
  });

  test("an empty bar keeps its place, the last one too", () => {
    const { block } = read("pitches", "c4.1 | | c4.1");
    const empty = block.bars[1] as TabBar;
    const text = serializePart(
      { ...block, bars: [...block.bars, empty] },
      "pitches",
    );
    expect(text).toBe("c4.1 |\nr.1 |\nc4.1 |\nr.1 |");
    expect(read("pitches", text).block.bars).toHaveLength(4);
  });

  test("a tie that holds nothing becomes a note", () => {
    const { block } = read("frets", "3.3.2 -.3.2");
    const [first] = block.bars;
    const tail = { ...first, beats: first?.beats.slice(1) } as TabBar;
    expect(serializePart({ ...block, bars: [tail] }, "frets")).toBe("3.3.2 |");
  });

  for (const notation of ["frets", "pitches", "drums"] as const) {
    test(`${notation}: any block reads back the same`, () => {
      for (let seed = 1; seed <= 300; seed++) {
        const block = randomBlock(notation, seed);
        const source = serializePart(block, notation);
        expect(read(notation, source).block).toEqual(block);
        expect(source.split("\n")).toHaveLength(block.bars.length);
      }
    });
  }
});

describe("partBeats", () => {
  test("an odd bar still takes one bar of the song", () => {
    const { block } = read(
      "drums",
      "bd.2 sn.2 |\n\\ts 2 4 bd.4 sn.4 |\n\\ts 4 4 bd.1 |",
    );
    expect(
      partBeats(block).map(({ start, length }) => [start, length]),
    ).toEqual([
      [0, 0.5],
      [0.5, 0.5],
      [1, 0.5],
      [1.5, 0.5],
      [2, 1],
    ]);
  });
});

describe("note and drum names", () => {
  test("every MIDI note has a name that reads back", () => {
    for (let midi = 0; midi < 128; midi++) {
      expect(parsePitch(pitchName(midi))).toBe(midi);
    }
    expect(pitchName(60)).toBe("c4");
    expect(drumName(38)).toBe("sn");
    expect(drumName(56)).toBe("56");
  });
});
