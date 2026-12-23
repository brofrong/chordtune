import { describe, expect, test } from "bun:test";

import { songMidi } from "@chordtune/audio";
import {
  type DraftedSong,
  parse,
  parsePart,
  partBeats,
  songTuning,
  timeline,
} from "@chordtune/chord-sheet";
import * as alphaTab from "@coderline/alphatab/core";

import { fileKind, guessName, importFile } from "./import-file";

/** A Guitar Pro 7 file of the score written as alphaTex. */
function guitarPro(tex: string, name = "Band - Song.gp"): File {
  const settings = new alphaTab.Settings();
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, settings);
  const bytes = new alphaTab.exporter.Gp7Exporter().export(score, settings);
  return new File([new Uint8Array(bytes)], name);
}

/** Bars of the text; every part must have as many, and each of its bars must be full. */
function checkedBars({ content, rhythms, parts }: DraftedSong): number {
  const { doc, diagnostics } = parse(content);
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const last = timeline(doc, rhythms).at(-1);
  const bars = Math.round((last?.start ?? 0) + (last?.length ?? 0));
  for (const part of parts) {
    const { block, diagnostics: problems } = parsePart(part);
    expect(problems).toEqual([]);
    expect(block.playOrder).toHaveLength(bars);
  }
  return bars;
}

const BAND = String.raw`
\title "Song" \artist "Band" \tempo 100
\track "Rhythm" \staff {tabs} \tuning (E4 B3 G3 D3 A2 D2) \instrument 29
  \section "Verse"
  \ro (0.6{pm} 0.5{pm} 2.4{pm}).8 0.6{pm} 0.6 0.6 (3.6 3.5 5.4).4{v} r.4 |
  3.6{h}.4 5.6 5.6{sl} 7.6 |
  \ae 1 7.4{b (0 4)}.2 r.2 |
  \rc 2 \ae 2 (0.6 0.5 2.4).1 |
  \section "Chorus"
  \ts (5 4) \tempo 140 0.6.4 0.6 0.6 0.6 0.6 |
  \ts (4 4) 3.6.4 3.6 3.6 3.6 | 5.6.4 5.6 5.6 5.6 | x.6.4 5.6 5.6 5.6
\track "Bass" \staff {tabs} \tuning (G2 D2 A1 D1) \instrument 33
  0.4.1 | 3.4.1 | 5.4.1 | 0.4.1 | 0.4.1 | 3.4.1 | 5.4.1 | 5.4.1
\track "Kit" \instrument percussion \articulation defaults
  ("Kick (hit)" "Hi-Hat (closed)").4 "Snare (hit)" "Kick (hit)" "Snare (hit)" |
`;

describe("a Guitar Pro file", () => {
  test("becomes a song whose text and parts have the same bars", async () => {
    const { song, skipped } = await importFile(guitarPro(BAND));
    expect(skipped).toEqual([]);
    expect(song).toMatchObject({
      title: "Song",
      artist: "Band",
      tuning: "drop-d",
      capo: 0,
    });
    // Eight bars on paper: 1 2 3 · 1 2 4 · 5 6 7 8.
    expect(checkedBars(song)).toBe(10);
    expect(song.parts.map((part) => part.instrument)).toEqual([
      "guitar",
      "bass",
      "drums",
    ]);
    expect(song.recording.barStarts).toEqual([]);
  });

  test("keeps frets, techniques, meters and tempo", async () => {
    const { song } = await importFile(guitarPro(BAND));
    const [guitar] = song.parts;
    expect(guitar?.strings).toEqual([38, 45, 50, 55, 59, 64]);
    const { block } = parsePart(guitar as (typeof song.parts)[number]);
    const bars = block.playOrder.map((index) => block.bars[index]);
    expect(bars[0]?.beats[0]).toMatchObject({ palmMute: true, duration: 8 });
    expect(
      bars[0]?.beats[0]?.notes
        .map(({ string, fret }) => `${fret}.${string}`)
        .sort(),
    ).toEqual(["0.5", "0.6", "2.4"]);
    expect(bars[1]?.beats[0]?.notes[0]?.effects.hammer).toBe(true);
    expect(bars[1]?.beats[2]?.notes[0]?.effects.slide).toBe(true);
    expect(bars[2]?.beats[0]?.notes[0]?.effects.bend).toEqual([0, 4]);
    // The second ending is played the second time.
    expect(bars[5]?.beats[0]?.notes).toHaveLength(3);
    expect(bars[6]?.time).toEqual([5, 4]);
    expect(bars.at(-1)?.beats[0]?.notes[0]?.fret).toBe("x");
    expect(song.tempo).toBe(100);
    expect(song.content).toContain("[Chorus] 140bpm");
  });

  test("names chords of the file as the hand plays them, over a capo too", async () => {
    const { song } = await importFile(
      guitarPro(String.raw`
\track "Guitar" \staff {tabs} \tuning (E4 B3 G3 D3 A2 E2) \capo 2 \instrument 25
\chord ("Am" 0 1 2 2 0 x) \chord ("G" 3 0 0 0 2 3)
(0.5 2.4 2.3 1.2 0.1).2{ch "Am"} (3.6 2.5 0.4 0.3).2{ch "G"} |
(0.5 2.4 2.3 1.2 0.1).1{ch "Am"} | (0.5 2.4 2.3 1.2 0.1).1`),
    );
    expect(song.capo).toBe(2);
    expect(song.content.replaceAll(" ", "")).toContain("|${Am}${G}|${Am}|");
    expect(checkedBars(song)).toBe(3);
  });

  test("merges voices and moves what a part cannot write to where it can", async () => {
    const { song } = await importFile(
      guitarPro(String.raw`
\track "Guitar" \staff {tabs} \instrument 25
\voice
  0.1.8 1.1 0.1 1.1 0.1 1.1 0.1 1.1 | 0.1.16{tu 7} 0.1.16{tu 7} 0.1.16{tu 7} 0.1.16{tu 7} 0.1.16{tu 7} 0.1.16{tu 7} 0.1.16{tu 7} r.4 r.2 |
  0.1.64 0.1.64 0.1.32 r.16 r.8 r.4 r.2
\voice
  0.6.2 2.6.2 | r.1 | r.1`),
    );
    expect(checkedBars(song)).toBe(3);
    const { block } = parsePart(song.parts[0] as (typeof song.parts)[number]);
    for (const { start, length } of partBeats(block)) {
      expect(length).toBeGreaterThan(0);
      expect(start).toBeLessThan(3);
    }
    const [first] = block.bars;
    expect(first?.beats).toHaveLength(8);
    expect(
      first?.beats[0]?.notes.map((note) => note.string).sort((a, b) => a - b),
    ).toEqual([1, 6]);
    // The bass note sounds on under the melody.
    expect(first?.beats[1]?.notes.find((note) => note.string === 6)?.tie).toBe(
      true,
    );
  });

  test("puts the words of the singer over the bars", async () => {
    const { song } = await importFile(
      guitarPro(String.raw`
\track "Vocals" \staff {score} \instrument 53
\lyrics "Hel-lo dark-ness my old friend"
C4.4 D4 E4 F4 | G4.4 A4 G4 r |
C4.1
\track "Guitar" \staff {tabs} \instrument 25
(0.5 2.4 2.3 1.2 0.1).1 | (3.6 2.5 0.4 0.3).1 | (0.5 2.4 2.3 1.2 0.1).1`),
    );
    expect(song.content).toContain("Hello dark");
    expect(song.content.replace(/\$\{.*?\}|\|/g, "")).toContain(
      "Hello darkness my old friend",
    );
    expect(checkedBars(song)).toBe(3);
  });

  test("that is no such file is an error", async () => {
    await expect(
      importFile(new File(["not a score"], "song.gp5")),
    ).rejects.toThrow();
  });
});

/** A one-track MIDI file from `[delta, ...bytes]` events. */
function midiFile(events: number[][], name = "Tune.mid"): File {
  const data = [...events, [0, 0xff, 0x2f, 0]].flatMap(
    ([delta = 0, ...rest]) => [0x80 | (delta >> 7), delta & 0x7f, ...rest],
  );
  const size = [24, 16, 8, 0].map((shift) => (data.length >> shift) & 0xff);
  return new File(
    [
      new Uint8Array([
        0x4d,
        0x54,
        0x68,
        0x64,
        0,
        0,
        0,
        6,
        0,
        0,
        0,
        1,
        1,
        0xe0,
        0x4d,
        0x54,
        0x72,
        0x6b,
        ...size,
        ...data,
      ]),
    ],
    name,
  );
}

describe("a MIDI file", () => {
  const chord = (pitches: number[], length: number) => [
    ...pitches.map((pitch) => [0, 0x90, pitch, 100]),
    ...pitches.map((pitch, i) => [i === 0 ? length : 0, 0x80, pitch, 0]),
  ];

  test("keeps its bars, meter and tempo", async () => {
    const { song } = await importFile(
      midiFile([
        [0, 0xff, 0x58, 4, 3, 2, 24, 8],
        // 0.75 s a quarter: 80 bpm.
        [0, 0xff, 0x51, 3, 0x0b, 0x71, 0xb0],
        [0, 0xc0, 25],
        ...chord([57, 60, 64], 1440),
        ...chord([55, 59, 62], 1440),
        ...chord([53, 57, 60], 1440),
        ...chord([57, 60, 64], 1440),
      ]),
    );
    expect(checkedBars(song)).toBe(4);
    expect(song.tempo).toBe(80);
    expect(song.rhythms[0]?.time).toBe("3/4");
    expect(song.title).toBe("Tune");
    expect(song.content).toContain("${Am}");
    expect(song.content).toContain("${G}");
    expect(song.parts[0]?.instrument).toBe("guitar");
  });

  test("without notes is an error", async () => {
    await expect(importFile(midiFile([]))).rejects.toThrow();
  });
});

test("a song saved as MIDI reads back with the same bars and notes", async () => {
  const { song } = await importFile(guitarPro(BAND));
  const bytes = songMidi(
    {
      doc: parse(song.content).doc,
      rhythms: song.rhythms,
      parts: song.parts,
      bpm: song.tempo,
      sound: { capo: song.capo, tuning: songTuning(song.tuning), voicings: {} },
    },
    { title: "Band - Song", chords: "Chords" },
  );
  const { song: again } = await importFile(
    new File([bytes], "Band - Song.mid"),
  );
  expect(checkedBars(again)).toBe(checkedBars(song));
  expect(again).toMatchObject({ title: "Song", artist: "Band", tempo: 100 });
  // The chorus is faster, and still is.
  expect(again.content).toContain("[Chorus] 140bpm");
  const hits = ({ parts }: DraftedSong, instrument: string) =>
    parts
      .filter((part) => part.instrument === instrument)
      .flatMap((part) => parsePart(part).block.bars)
      .flatMap((bar) => bar.beats)
      .flatMap((beat) => beat.notes)
      .filter((note) => !note.tie).length;
  for (const instrument of ["guitar", "bass", "drums"]) {
    expect(hits(again, instrument)).toBe(hits(song, instrument));
  }
});

test("tells files apart by name and type", () => {
  const kind = (name: string, type = "") => fileKind({ name, type });
  expect(kind("a.gp5")).toBe("score");
  expect(kind("A.GPX")).toBe("score");
  expect(kind("a.gp")).toBe("score");
  expect(kind("a.mid", "audio/midi")).toBe("midi");
  expect(kind("a.mp3", "audio/mpeg")).toBe("audio");
  expect(kind("voice", "audio/mp4")).toBe("audio");
  expect(kind("a.pdf", "application/pdf")).toBeNull();
});

test("reads the artist and the title from a file name", () => {
  expect(guessName("Кино - Группа крови.mp3")).toEqual({
    artist: "Кино",
    title: "Группа крови",
  });
  expect(guessName("03. LUMEN — Гореть (Official Video).m4a")).toEqual({
    artist: "LUMEN",
    title: "Гореть",
  });
  expect(guessName("my_song.gp5")).toEqual({ artist: null, title: "my song" });
});
