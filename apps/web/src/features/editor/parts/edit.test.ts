import { describe, expect, test } from "bun:test";

import type { SongPart } from "@chordtune/chord-sheet";

import {
  barSpan,
  changeString,
  copyNotes,
  enterNote,
  moveNotes,
  pasteNotes,
  removeNotes,
  retune,
  setLength,
  tieBack,
  toggleEffect,
  toggleHit,
  transposeNotes,
} from "./edit";
import { pieces, QUARTER, readBar, writeBar } from "./notes";
import { type EditPart, editPart, partSource } from "./part";

const GUITAR = [40, 45, 50, 55, 59, 64];
const E8 = QUARTER / 2;

function part(source: string, patch: Partial<SongPart> = {}): EditPart {
  const { part: made, diagnostics } = editPart({
    id: "p",
    name: "P",
    instrument: "guitar",
    program: 25,
    strings: GUITAR,
    capo: 0,
    volume: 1,
    pan: 0,
    preset: null,
    source,
    ...patch,
  });
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return made;
}
const piano = (source: string) =>
  part(source, { instrument: "piano", strings: [] });
const drums = (source: string) =>
  part(source, { instrument: "drums", strings: [] });

/** Every bar must be exactly full: the parser warns when it is not. */
function text(edited: EditPart | null): string {
  if (!edited) {
    throw new Error("The edit was refused");
  }
  const source = partSource(edited);
  const { diagnostics } = editPart({ ...edited, source });
  expect(diagnostics).toEqual([]);
  return source;
}

/** The same music, however the durations are grouped. */
const canonical = (source: string, like: EditPart) =>
  text({ ...editPart({ ...like, source }).part, source: null });

function expectMusic(actual: EditPart | null, source: string) {
  expect(text(actual)).toBe(canonical(source, actual as EditPart));
}

describe("pieces", () => {
  const lengths = (from: number, to: number, rest = false) =>
    pieces(from, to, rest).map((p) => p.ticks);

  test("rests sit on the beats", () => {
    expect(lengths(240, 1920, true)).toEqual([240, 480, 960]);
    expect(lengths(0, 1440, true)).toEqual([1440]);
  });
  test("notes are written as one length when there is one", () => {
    expect(lengths(240, 720)).toEqual([480]);
    expect(lengths(0, 600)).toEqual([480, 120]);
  });
  test("triplets are finished before the straight beats go on", () => {
    expect(lengths(160, 1920)).toEqual([320, 1440]);
    expect(lengths(320, 640)).toEqual([320]);
  });
  test("every grid position adds up to the bar", () => {
    for (const step of [60, 40, 48, 160, 320]) {
      for (let at = 0; at < 1920; at += step) {
        for (const rest of [true, false]) {
          expect(lengths(at, 1920, rest).reduce((a, b) => a + b, 0)).toBe(
            1920 - at,
          );
          expect(lengths(0, at, rest).reduce((a, b) => a + b, 0)).toBe(at);
        }
      }
    }
  });
});

describe("a bar read and written", () => {
  test.each([
    ":8 0.6 2.5 2.4 1.3 0.2 1.3 2.4 2.5 |",
    ":8 0.6{tu 3} 2.5{tu 3} 2.4{tu 3} 1.3.4 r.2 |",
    "(0.6 2.5 2.4).4{pm} (0.6 2.5 2.4).4{d} 3.6.8{h} 5.6.4 |",
    "5.3.4{b (0 4)} 5.3.4{v} 7.3.4{sl} 9.3.4 |",
  ])("stays the same: %s", (source) => {
    const made = part(source);
    const bar = made.bars[0];
    if (!bar) {
      throw new Error("no bar");
    }
    const again = writeBar(readBar(bar, 1920), bar);
    expect(again).toEqual(bar);
  });

  test("an untouched part keeps its source", () => {
    const source = "\\tempo 90 5.3.4   r r r |";
    expect(partSource(part(source))).toBe(source);
  });

  test("repeats are written out to match the bars of the song", () => {
    expect(part("\\ro 1.1.1 | \\rc 2 2.1.1 | 3.1.1").bars).toHaveLength(5);
  });
});

describe("entering notes", () => {
  test("a rest gives room for the length of the tool", () => {
    const made = enterNote(
      part("r.1"),
      { bar: 0, tick: 0 },
      { string: 3, fret: 5 },
      E8,
    );
    expectMusic(made, "5.3.8 r.8 r.4 r.2 |");
  });
  test("in the middle of a rest", () => {
    const made = enterNote(
      part("r.1"),
      { bar: 0, tick: QUARTER },
      { string: 3, fret: 5 },
      QUARTER,
    );
    expectMusic(made, ":4 r 5.3 r.2 |");
  });
  test("a fret typed over a note replaces it", () => {
    const made = enterNote(
      part("5.3.4 7.3 r.2"),
      { bar: 0, tick: QUARTER + 10 },
      { string: 3, fret: 9 },
      E8,
    );
    expectMusic(made, ":4 5.3 9.3 r.2 |");
  });
  test("another string makes a chord", () => {
    const made = enterNote(
      part("5.3.4 r r.2"),
      { bar: 0, tick: 0 },
      { string: 4, fret: 7 },
      E8,
    );
    expectMusic(made, "(7.4 5.3).4 r.4 r.2 |");
  });
  test("a long note goes over the bar line as a tie, up to the next note", () => {
    const made = enterNote(
      part("r.2 r.4 r.4 | r.4 3.1.4 r.2"),
      { bar: 0, tick: 3 * QUARTER },
      { string: 1, fret: 0 },
      4 * QUARTER,
    );
    expectMusic(made, "r.2{d} 0.1.4 |\n:4 -.1 3.1 r.2 |");
  });
  test("the fret of a tied note changes on both sides of the bar line", () => {
    const made = enterNote(
      part("r.2 5.3.2 | -.3.1"),
      { bar: 1, tick: 0 },
      { string: 3, fret: 7 },
      E8,
    );
    expectMusic(made, ":2 r 7.3 |\n-.3.1 |");
  });
  test("a piano roll puts a note over a held one", () => {
    const made = enterNote(
      piano("c4.1"),
      { bar: 0, tick: 960 },
      { pitch: 64 },
      480,
      true,
    );
    expectMusic(made, "c4.2 (-c4 e4).4 -c4.4 |");
  });
});

describe("removing", () => {
  test("leaves a rest", () => {
    const made = removeNotes(part(":4 1.1 2.1 3.1 4.1"), {
      from: QUARTER,
      to: 2 * QUARTER,
    });
    expectMusic(made, ":4 1.1 r 3.1 4.1 |");
  });
  test("takes the tied piece of the next bar along", () => {
    const made = removeNotes(part("1.1.2 5.3.2 | -.3.2 2.1.2"), {
      from: 2 * QUARTER,
      to: 4 * QUARTER,
    });
    expectMusic(made, ":2 1.1 r |\n:2 r 2.1 |");
  });
  test("one string of a chord", () => {
    const made = removeNotes(
      part("(1.1 2.2).1"),
      { from: 0, to: 1 },
      (note) => note.string === 2,
    );
    expectMusic(made, "1.1.1 |");
  });
});

describe("lengths", () => {
  test("shorter leaves a rest", () => {
    expectMusic(
      setLength(part(":4 1.1 2.1 r.2"), { from: 0, to: 1 }, E8),
      "1.1.8 r.8 2.1.4 r.2 |",
    );
  });
  test("longer covers the next note", () => {
    expectMusic(
      setLength(part(":8 1.1 2.1 3.1 4.1 r.2"), { from: 0, to: 1 }, 480),
      "1.1.4 3.1.8 4.1.8 r.2 |",
    );
  });
  test("over the bar line", () => {
    expectMusic(
      setLength(part("r.2 r.4 1.1.4 | r.1"), { from: 1440, to: 1441 }, 960),
      "r.2 r.4 1.1.4 |\n-.1.4 r.4 r.2 |",
    );
  });
  test("many beats at once do not cover each other", () => {
    expectMusic(
      setLength(part(":8 1.1 r 3.1 r r.2"), { from: 0, to: 960 }, 480),
      ":4 1.1 3.1 r.2 |",
    );
  });
});

describe("moving", () => {
  test("a note late by a sixteenth goes back", () => {
    const made = moveNotes(
      part("1.1.4{d} r.16 2.1.8 r.16 r.4 | r.1"),
      { from: 840, to: 841 },
      -120,
    );
    expectMusic(made, "1.1.4{d} 2.1.8 r.2 |\nr.1 |");
  });
  test("does not cover the next note", () => {
    const made = moveNotes(
      part(":8 1.1 2.1 3.1 4.1 r.2"),
      { from: 0, to: 1 },
      120,
    );
    expectMusic(made, "r.16 1.1.16 2.1.8 3.1.8 4.1.8 r.2 |");
  });
  test("over the bar line", () => {
    const made = moveNotes(
      part("r.2 r.4 1.1.4 | r.1"),
      { from: 1440, to: 1441 },
      480,
    );
    expectMusic(made, "r.1 |\n1.1.4 r.4 r.2 |");
  });
  test("not out of the song", () => {
    const made = part("1.1.1");
    expect(moveNotes(made, { from: 0, to: 1 }, -120)).toBe(made);
  });
});

describe("pitch and strings", () => {
  test("the same pitch on another string", () => {
    expectMusic(changeString(part("5.6.1"), { from: 0, to: 1 }, 1), "0.5.1 |");
    expect(changeString(part("4.6.1"), { from: 0, to: 1 }, 1)).toBeNull();
  });
  test("transposes and refuses to leave the neck", () => {
    expectMusic(
      transposeNotes(part("(1.1 3.2).1"), { from: 0, to: 1 }, 2),
      "(5.2 3.1).1 |",
    );
    expect(transposeNotes(part("1.1.1"), { from: 0, to: 1 }, -2)).toBeNull();
  });
  test("a new tuning keeps the notes", () => {
    const made = retune(part("2.6.2 0.5.2"), [38, 45, 50, 55, 59, 64]);
    expectMusic(made, ":2 4.6 0.5 |");
  });
});

describe("effects", () => {
  test("on, then off", () => {
    const on = toggleEffect(part("5.3.2 7.3.2"), { from: 0, to: 1 }, "hammer");
    expectMusic(on, ":2 5.3{h} 7.3 |");
    expectMusic(toggleEffect(on, { from: 0, to: 1 }, "hammer"), ":2 5.3 7.3 |");
  });
  test("a bend goes full, half, off", () => {
    let made = part("5.3.1");
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      made = toggleEffect(made, { from: 0, to: 1 }, "bend");
      seen.push(text(made));
    }
    expect(seen).toEqual(["5.3.1{b (0 4)} |", "5.3.1{b (0 2)} |", "5.3.1 |"]);
  });
  test("palm mute over a selection", () => {
    expectMusic(
      toggleEffect(part(":2 1.6 1.6"), { from: 0, to: 1920 }, "palmMute"),
      ":2 1.6{pm} 1.6{pm} |",
    );
  });
});

describe("ties", () => {
  test("a second hit becomes a held note", () => {
    expectMusic(
      tieBack(part(":4 5.3 5.3 r.2"), { bar: 0, tick: 480 }, 240),
      ":2 5.3 r |",
    );
  });
  test("over the bar line and back", () => {
    const tied = tieBack(
      part("r.2 5.3.2 | 5.3.2 r.2"),
      { bar: 1, tick: 0 },
      240,
    );
    expectMusic(tied, ":2 r 5.3 |\n:2 -.3 r |");
    expectMusic(
      tieBack(tied, { bar: 1, tick: 0 }, 240),
      ":2 r 5.3 |\n:2 5.3 r |",
    );
  });
  test("on a rest the note before is held longer", () => {
    expectMusic(
      tieBack(part("5.3.4 r r.2"), { bar: 0, tick: 480 }, 240),
      "5.3.4{d} r.8 r.2 |",
    );
  });
});

describe("copy and paste", () => {
  test("a bar over another", () => {
    const made = part(":2 1.1 2.1 | 9.1.1 | 3.1.1");
    const clip = copyNotes(made, barSpan(made, 0));
    expectMusic(
      pasteNotes(made, barSpan(made, 1).from, clip),
      ":2 1.1 2.1 |\n:2 1.1 2.1 |\n3.1.1 |",
    );
  });
  test("beats across the bar line", () => {
    const made = part(":2 1.1 2.1 | r.1");
    const clip = copyNotes(made, { from: 0, to: 1920 });
    expectMusic(pasteNotes(made, 960, clip), ":2 1.1 1.1 |\n:2 2.1 r |");
  });
  test("frets to the names of notes and back", () => {
    const guitar = part("(0.6 2.5).1");
    const clip = copyNotes(guitar, barSpan(guitar, 0));
    const keys = pasteNotes(piano("r.1"), 0, clip);
    expectMusic(keys, "(e2 b2).1 |");
    expectMusic(
      pasteNotes(part("r.1"), 0, copyNotes(keys, barSpan(keys, 0))),
      "(0.6 2.5).1 |",
    );
  });
  test("drums go only to drums", () => {
    const kit = drums("bd.1");
    const guitar = part("r.1");
    expect(pasteNotes(guitar, 0, copyNotes(kit, barSpan(kit, 0)))).toBe(guitar);
  });
});

describe("drums", () => {
  test("a hit appears and goes", () => {
    const on = toggleHit(drums("bd.2 sn.2"), { bar: 0, tick: 0 }, 42);
    expectMusic(on, ":2 (bd hh) sn |");
    expectMusic(toggleHit(on, { bar: 0, tick: 0 }, 42), ":2 bd sn |");
  });
  test("lengths follow the next hit", () => {
    expectMusic(
      toggleHit(drums("bd.1"), { bar: 0, tick: 240 }, 42),
      "bd.8 hh.8 r.2{d} |",
    );
  });
});

test("edits leave the other bars alone", () => {
  const made = part("1.1.1 | 2.1.1 | 3.1.1");
  const next = enterNote(
    made,
    { bar: 1, tick: 0 },
    { string: 1, fret: 7 },
    480,
  );
  expect(next.bars[0]).toBe(made.bars[0]);
  expect(next.bars[2]).toBe(made.bars[2]);
});
