import type { FollowEvent } from "../types";

/** Lines of chords split by `|` into bars; `/` in front starts a new section. */
export function songOf(lines: readonly string[]): FollowEvent[] {
  const events: FollowEvent[] = [];
  let beat = 0;
  let section = -1;
  lines.forEach((text, line) => {
    if (line === 0 || text.startsWith("/")) {
      section += 1;
    }
    for (const bar of text.replace(/^\//, "").split("|")) {
      const chords = bar.trim().split(/\s+/);
      for (const chord of chords) {
        const beats = 4 / chords.length;
        events.push({
          id: events.length,
          beat,
          beats,
          chord,
          section,
          line,
        });
        beat += beats;
      }
    }
  });
  return events;
}

/** Notes as `pitch:beats` or `pitch+pitch:beats`, one string per line. */
export function riffOf(lines: readonly string[]): FollowEvent[] {
  const events: FollowEvent[] = [];
  let beat = 0;
  lines.forEach((text, line) => {
    for (const token of text.trim().split(/\s+/)) {
      const [pitches, beats = "0.5"] = token.split(":");
      events.push({
        id: events.length,
        beat,
        beats: Number(beats),
        pitches: pitches.split("+").map(Number),
        section: 0,
        line,
      });
      beat += Number(beats);
    }
  });
  return events;
}

export const SONGS = {
  /** Four chords, every line different. */
  common: [
    "Am | F | C | G",
    "Am | Dm | E | Am",
    "/F | G | C | Am",
    "Dm | G | C | E",
    "/C | Em | F | Fm",
    "Am | F | Dm | E",
  ],
  /** Neighbours share two notes of three. */
  close: [
    "Am | C | Em | G",
    "Em | G | C | Am",
    "/D | Bm | G | Em",
    "Am | C | G | Em",
    "/Bm | D | A | F#m",
    "C | Am | F | Dm",
  ],
  /** The same chord for several bars: only the clock moves the song. */
  held: [
    "Am | Am | Dm | Dm",
    "E | E | Am | Am",
    "/G | G | C | C",
    "F | F | E | E",
    "/Am | Am | Am | Am",
    "Dm | Dm | E | Am",
  ],
  rich: [
    "D | Dsus4 | G/B | A7",
    "Bm7 | Em7 | G | A7",
    "/Cmaj7 | Am7 | D/F# | G",
    "Em7 | A7 | Dm7 | G7",
    "/C | C/B | Am | Am/G",
    "Fmaj7 | E7 | Am | G",
  ],
  /** Two chords a bar. */
  fast: [
    "Am G | F E | Am G | C E",
    "/C G | Am F | C G | F G",
    "Dm Am | E Am | Dm F | E E7",
    "/F G | C Am | F G | C C7",
  ],
} as const;

export const RIFFS = {
  /** One string low riff with repeated notes. */
  low: [
    "40 40 43:1 45 43 40 38",
    "40 40 43:1 47 45 43:1",
    "40 40 43:1 45 43 40 38",
    "36+43:1 38+45:1 40+47:2",
  ],
  melody: [
    "64 67 69:1 69 71 72:1",
    "72 74 71:1 71 69 67:1",
    "69 67 64:1 62 64 60:1",
    "59 60 62:1 64 62 57:2",
  ],
  picking: [
    "45 57 60 64 60 57 60 57",
    "41 53 57 60 57 53 57 53",
    "48 55 60 64 60 55 60 55",
    "43 55 59 62 59 55 59 55",
  ],
} as const;
