import type { Rhythm, SongPart } from "@chordtune/chord-sheet";

import type { LabSource } from "./lab-song";

/** A small song of our own, so the lab has something to play without a server. */

const CONTENT = `[Вступление]
| \${Am} | \${F} | \${C} | \${G} |

[Куплет]
| \${Am}Тихо над рекой, | \${F}лодки на мели, |
| \${C}кто-то над водой | \${G}лампу засветил. |
| \${Am}Ветер пахнет льдом, | \${F}снегом и землёй, |
| \${C}и огни кругом | \${G}ходят за волной. |

[Припев]
| \${F}Плыви, мой свет, | \${G}по тёмной воде, |
| \${C}пока рассвет | \${Am}не знает, где |
| \${F}мы ждём с тобой | \${G}других берегов, |
| \${C}и голос твой | \${G}ведёт без слов. |

[Проигрыш]
| \${Am} | \${F} | \${C} | \${G} |

[Припев]
| \${F}Плыви, мой свет, | \${G}по тёмной воде, |
| \${C}пока рассвет | \${Am}не знает, где |
| \${F}мы ждём с тобой | \${G}других берегов, |
| \${C}и голос твой | \${G}ведёт без слов. |`;

const VERSE = ["Am", "F", "C", "G", "Am", "F", "C", "G"] as const;
const CHORUS = ["F", "G", "C", "Am", "F", "G", "C", "G"] as const;
const TURN = ["Am", "F", "C", "G"] as const;
type Chord = (typeof TURN)[number];

const RIFF = [
  "5.4{h} 7.4 5.3 7.3 5.2 7.3 5.3 7.4 |",
  "3.4 5.4 5.3 7.3 5.3 5.4 3.4 r |",
  "5.3 7.3 5.2 8.2 8.1 5.1 8.2 5.2 |",
  "5.1 8.2 7.3{v} 5.3 7.4 5.4 3.4 r |",
];
const PICKING: Record<Chord, string> = {
  Am: "0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 |",
  F: "1.6 3.4 2.3 1.2 1.1 1.2 2.3 3.4 |",
  C: "3.5 2.4 0.3 1.2 0.1 1.2 0.3 2.4 |",
  G: "3.6 0.4 0.3 0.2 3.1 0.2 0.3 0.4 |",
};
const HITS: Record<Chord, string> = {
  Am: "(0.5 2.4 2.3 1.2 0.1).4 (2.3 1.2 0.1).8 (2.3 1.2 0.1).8 r.8 (2.3 1.2 0.1).8 (0.5 2.4 2.3 1.2).8 (2.3 1.2 0.1).8 |",
  F: "(1.6 3.5 3.4 2.3 1.2 1.1).4 (2.3 1.2 1.1).8 (2.3 1.2 1.1).8 r.8 (2.3 1.2 1.1).8 (1.6 3.5 3.4 2.3).8 (2.3 1.2 1.1).8 |",
  C: "(3.5 2.4 0.3 1.2 0.1).4 (0.3 1.2 0.1).8 (0.3 1.2 0.1).8 r.8 (0.3 1.2 0.1).8 (3.5 2.4 0.3 1.2).8 (0.3 1.2 0.1).8 |",
  G: "(3.6 2.5 0.4 0.3 0.2 3.1).4 (0.3 0.2 3.1).8 (0.3 0.2 3.1).8 r.8 (0.3 0.2 3.1).8 (3.6 2.5 0.4 0.3).8 (0.3 0.2 3.1).8 |",
};
const ROOT: Record<Chord, string> = {
  Am: "0.3 0.3 r 0.3 2.2 r 0.3 2.3 |",
  F: "1.4 1.4 r 1.4 3.3 r 1.4 0.3 |",
  C: "3.3 3.3 r 3.3 2.2 r 3.3 2.3 |",
  G: "3.4 3.4 r 3.4 0.2 r 3.4 2.3 |",
};
const TRIAD: Record<Chord, string> = {
  Am: "(a3 c4 e4).1 |",
  F: "(a3 c4 f4).1 |",
  C: "(g3 c4 e4).1 |",
  G: "(g3 b3 d4).1 |",
};
const BEAT = ":8 (bd hh) hh (sn hh) hh (bd hh) (bd hh) (sn hh) hh |";
const FILL = ":8 (bd hh) hh (sn hh) hh :16 sn sn t1 t1 t2 t2 t3 t3 |";
const SILENCE = "r.1 |";
const SUNG_VERSE = [
  ":8 e4 e4 e4 d4 c4.2 |",
  ":8 c4 c4 c4 d4 a3.2 |",
  ":8 g4 g4 g4 e4 d4.2 |",
  ":8 d4 d4 e4 d4 b3.2 |",
];
const SUNG_CHORUS = [
  ":8 a4 a4 a4.4 c5.2 |",
  ":8 b4 b4 b4 a4 g4.2 |",
  ":8 g4 g4 g4.4 e4.2 |",
  ":8 e4 e4 e4 d4 c4.2 |",
];

const twice = <T>(list: readonly T[]) => [...list, ...list];
const silent = (bars: number) => Array<string>(bars).fill(SILENCE);

function part(
  id: string,
  name: string,
  instrument: SongPart["instrument"],
  strings: number[],
  program: number,
  bars: readonly string[],
): SongPart {
  return {
    id,
    name,
    instrument,
    program,
    strings,
    capo: 0,
    volume: 0.8,
    pan: 0,
    preset: null,
    source: bars.join("\n"),
  };
}

const eighths = (bar: string) => `:8 ${bar}`;
const chorusHits = CHORUS.map((chord) => HITS[chord]);
const drums = (bars: number) =>
  Array.from({ length: bars }, (_, i) => ((i + 1) % 8 === 0 ? FILL : BEAT));

const RHYTHM: Rhythm = {
  key: "A",
  name: "Шестёрка",
  kind: "strum",
  time: "4/4",
  steps: [
    { stroke: "D", accent: true },
    null,
    { stroke: "D" },
    { stroke: "U" },
    null,
    { stroke: "U" },
    { stroke: "D" },
    { stroke: "U" },
  ],
};

export const DEMO_ID = "demo";

export const DEMO_SONG: LabSource = {
  id: DEMO_ID,
  title: "Огни на воде",
  artist: "ChordTune",
  content: CONTENT,
  rhythms: [RHYTHM],
  tempo: 92,
  capo: null,
  tuning: "standard",
  voicings: {},
  recording: null,
  parts: [
    part("guitar-1", "Гитара", "guitar", [40, 45, 50, 55, 59, 64], 25, [
      ...RIFF.map(eighths),
      ...VERSE.map((chord) => eighths(PICKING[chord])),
      ...chorusHits,
      ...RIFF.map(eighths),
      ...chorusHits,
    ]),
    part("bass", "Бас", "bass", [28, 33, 38, 43], 33, [
      ...silent(4),
      ...[...VERSE, ...CHORUS].map((chord) => eighths(ROOT[chord])),
      ...silent(2),
      ...TURN.slice(2).map((chord) => eighths(ROOT[chord])),
      ...CHORUS.map((chord) => eighths(ROOT[chord])),
    ]),
    part("drums", "Барабаны", "drums", [], 0, [
      ...silent(4),
      ...drums(16),
      ...silent(3),
      FILL,
      ...drums(8),
    ]),
    part("piano", "Пианино", "piano", [], 0, [
      ...silent(12),
      ...CHORUS.map((chord) => TRIAD[chord]),
      ...TURN.map((chord) => TRIAD[chord]),
      ...CHORUS.map((chord) => TRIAD[chord]),
    ]),
    part("vocals", "Вокал", "vocals", [], 52, [
      ...silent(4),
      ...twice(SUNG_VERSE),
      ...twice(SUNG_CHORUS),
      ...silent(4),
      ...twice(SUNG_CHORUS),
    ]),
  ],
};
