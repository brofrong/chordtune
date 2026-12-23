import { describe, expect, test } from "bun:test";

import {
  parse,
  parseAlphaTex,
  serialize,
  timeline,
} from "@chordtune/chord-sheet";

import { editPart, partSource } from "../parts/part";
import { songMap } from "./song-map";
import {
  addSection,
  appendBars,
  breakLine,
  cellRange,
  deleteBars,
  deleteSection,
  duplicateBars,
  duplicateSection,
  insertBar,
  joinLines,
  mergeBar,
  mergeSection,
  moveBarLine,
  moveChord,
  movedPos,
  moveSection,
  putChord,
  removeMark,
  replaceChord,
  setRepeat,
  setTab,
  setWords,
  type Song,
  splitBar,
  splitSection,
} from "./structure";

/** A song whose part plays fret N in bar N, so it shows where every bar went. */
function song(content: string, { timed = true } = {}): Song {
  const { doc } = parse(content);
  const { count } = songMap(doc);
  const numbers = Array.from({ length: count }, (_, i) => i);
  return {
    doc,
    parts: timed
      ? [
          editPart({
            id: "guitar-1",
            name: "G",
            instrument: "guitar",
            program: 25,
            strings: [40, 45, 50, 55, 59, 64],
            capo: 0,
            volume: 1,
            pan: 0,
            preset: null,
            source: numbers.map((i) => `${i}.1.1 |`).join("\n"),
          }).part,
        ]
      : [],
    recording: timed
      ? {
          transcriptionId: null,
          youtubeId: null,
          barStarts: [...numbers, count].map((i) => i * 2),
        }
      : null,
  };
}
const text = (edited: Song) => serialize(edited.doc);
/** Frets of the part, bar by bar; `-` is a rest. */
const bars = (edited: Song) =>
  edited.parts[0]?.bars
    .map((bar) =>
      bar.beats
        .map((beat) => {
          const [note] = beat.notes;
          return note ? `${note.tie ? "~" : ""}${note.fret}` : "-";
        })
        .join(""),
    )
    .join(" ");
const starts = (edited: Song) => edited.recording?.barStarts;

/** Words, parts and recording must agree on the number of bars after any edit. */
function check(edited: Song): Song {
  const { count, cells } = songMap(edited.doc);
  const last = timeline(edited.doc, []).at(-1);
  expect(count).toBe(last ? last.start + last.length : 0);
  expect(cells.flatMap((cell) => cell.plays).sort((a, b) => a - b)).toEqual(
    Array.from({ length: count }, (_, i) => i),
  );
  for (const part of edited.parts) {
    expect(part.bars).toHaveLength(count);
    expect(editPart({ ...part, source: partSource(part) }).diagnostics).toEqual(
      [],
    );
  }
  if (edited.recording) {
    const { barStarts } = edited.recording;
    expect(barStarts).toHaveLength(count + 1);
    barStarts.forEach((sec, i) => {
      expect(sec).toBeGreaterThanOrEqual(0);
      if (i > 0) {
        expect(sec).toBeGreaterThan(barStarts[i - 1] ?? 0);
      }
    });
  }
  // What is written reads back as the same song.
  expect(serialize(parse(serialize(edited.doc)).doc)).toBe(
    serialize(edited.doc),
  );
  return edited;
}

const VERSE =
  "[A]\n|${Am}one |two ${G}three |${F}four |\n[B]\n|${C}five |${D}six |";

describe("songMap", () => {
  const plays = (content: string) =>
    songMap(parse(content).doc).cells.map((cell) => cell.plays);

  test("bars with lines, words alone hold the chord", () => {
    expect(plays("|${Am}a |b |${G}c |")).toEqual([[0], [1], [2]]);
  });
  test("without lines every chord is a bar", () => {
    expect(plays("la ${Am}a ${G}b\nwords\n${C}c")).toEqual([[0], [1], [], [2]]);
  });
  test("a repeat plays its bars again", () => {
    expect(plays("|${Am}a |b |${x2}\n|${G}c |")).toEqual([
      [0, 2],
      [1, 3],
      [],
      [4],
    ]);
  });
  test("a tab in the song takes its bars", () => {
    expect(
      plays(
        "${Am}a\n{start_of_alphatex}\n1.1.1 | 2.1.1\n{end_of_alphatex}\n${G}c",
      ),
    ).toEqual([[0], [1], [2], [3]]);
  });
});

describe("bars", () => {
  test("a new bar goes on with the chord and is empty in the parts", () => {
    const next = check(insertBar(song(VERSE), 1, "after"));
    expect(text(next)).toBe(
      "[A]\n|${Am}one |two ${G}three |${G} |${F}four |\n[B]\n|${C}five |${D}six |",
    );
    expect(bars(next)).toBe("0 1 - 2 3 4");
    expect(starts(next)).toEqual([0, 2, 3, 4, 6, 8, 10]);
  });
  test("before the first one", () => {
    const next = check(insertBar(song(VERSE), 0, "before"));
    expect(bars(next)).toBe("- 0 1 2 3 4");
    expect(starts(next)).toEqual([0, 1, 2, 4, 6, 8, 10]);
  });
  test("an extra bar goes everywhere, the rest stays with the sound", () => {
    const next = check(deleteBars(song(VERSE), [1]));
    expect(text(next)).toBe(
      "[A]\n|${Am}one |${F}four |\n[B]\n|${C}five |${D}six |",
    );
    expect(bars(next)).toBe("0 2 3 4");
    expect(starts(next)).toEqual([0, 4, 6, 8, 10]);
  });
  test("the last bars take the end of the song along", () => {
    const next = check(deleteBars(song(VERSE), cellRange(4, 3)));
    expect(text(next)).toBe("[A]\n|${Am}one |two ${G}three |${F}four |");
    expect(starts(next)).toEqual([0, 2, 4, 6]);
  });
  test("a copy", () => {
    const next = check(duplicateBars(song(VERSE), [0, 1]));
    expect(bars(next)).toBe("0 1 0 1 2 3 4");
    expect(text(next)).toStartWith(
      "[A]\n|${Am}one |two ${G}three |${Am}one |two ${G}three |${F}four |",
    );
  });
  test("split at a letter, and glued back", () => {
    const next = check(splitBar(song(VERSE), 1, 4));
    expect(text(next)).toStartWith(
      "[A]\n|${Am}one |two |${G}three |${F}four |",
    );
    expect(bars(next)).toBe("0 1 ~1 2 3 4");
    expect(next.parts[0]?.bars[1]?.time).toEqual([2, 4]);
    expect(starts(next)).toEqual([0, 2, 3, 4, 6, 8, 10]);
    const back = check(mergeBar(next, 1));
    expect(text(back)).toBe(VERSE);
    expect(bars(back)).toBe("0 1 2 3 4");
    expect(back.parts[0]?.bars[1]?.time).toBeUndefined();
    expect(starts(back)).toEqual([0, 2, 4, 6, 8, 10]);
  });
  test("split of a bar without words keeps both bars", () => {
    const next = check(splitBar(song("|${Am} |${G} |"), 0, 0));
    expect(text(next)).toBe("|${Am}|${Am} |${G} |");
  });
  test("a line without bar lines gets them when it needs them", () => {
    const next = check(mergeBar(song("la ${Am}one ${G}two ${F}three"), 0));
    expect(text(next)).toBe("|la ${Am}one ${G}two |${F}three|");
    const simple = check(deleteBars(song("la ${Am}one ${G}two"), [1]));
    expect(text(simple)).toBe("la ${Am}one ");
  });
  test("bars in a repeated line change in every repeat", () => {
    const repeated = song("|${Am}a |${G}b |${x2}\n|${F}c |");
    const next = check(deleteBars(repeated, [1]));
    expect(bars(next)).toBe("0 2 4");
    expect(text(next)).toBe("|${Am}a |${x2}|\n|${F}c |");
    expect(bars(check(insertBar(repeated, 1, "after")))).toBe("0 1 - 2 3 - 4");
  });
  test("the bar line moves over a word, the chords stay", () => {
    const next = check(
      moveBarLine(song("|${Am}one two |${G}three four |"), 1, -1),
    );
    expect(text(next)).toBe("|${Am}one |${G}two three four |");
    expect(text(check(moveBarLine(next, 1, 1)))).toBe(
      "|${Am}one two |${G}three four |",
    );
  });
  test("lines break and join without moving a bar", () => {
    const broken = check(breakLine(song(VERSE), 2));
    expect(text(broken)).toStartWith(
      "[A]\n|${Am}one |two ${G}three |\n|${F}four |\n[B]",
    );
    expect(bars(broken)).toBe("0 1 2 3 4");
    expect(text(check(joinLines(broken, 2)))).toBe(VERSE);
  });
  test("bars at the end", () => {
    const next = check(appendBars(song(VERSE), 2));
    expect(text(next)).toEndWith("|${D}six |\n|${D} |${D} |");
    expect(bars(next)).toBe("0 1 2 3 4 - -");
    expect(songMap(appendBars(song(""), 4).doc).count).toBe(4);
  });
  test("a repeat gives its copies the same music", () => {
    const next = check(setRepeat(song(VERSE), 0, 2));
    expect(bars(next)).toBe("0 1 2 0 1 2 3 4");
    expect(bars(check(setRepeat(next, 0, 1)))).toBe("0 1 2 3 4");
  });
});

describe("sections", () => {
  test("move with their music", () => {
    const next = check(moveSection(song(VERSE), 1, 0));
    expect(text(next)).toStartWith("[B]\n|${C}five |${D}six |\n[A]");
    expect(bars(next)).toBe("3 4 0 1 2");
  });
  test("copy", () => {
    const next = check(duplicateSection(song(VERSE), 0));
    expect(bars(next)).toBe("0 1 2 0 1 2 3 4");
    // The bars after the copy are still where they sound.
    expect(starts(next)?.slice(-3)).toEqual([6, 8, 10]);
  });
  test("delete and add", () => {
    expect(bars(check(deleteSection(song(VERSE), 0)))).toBe("3 4");
    const next = check(addSection(song(VERSE), "C", 2));
    expect(text(next)).toEndWith("[C]\n|${D} |${D} |");
  });
  test("start at a bar and go back", () => {
    const next = check(splitSection(song(VERSE), 2, "X"));
    expect(text(next)).toStartWith(
      "[A]\n|${Am}one |two ${G}three |\n[X]\n|${F}four |\n[B]",
    );
    expect(bars(next)).toBe("0 1 2 3 4");
    expect(songMap(check(mergeSection(next, 1)).doc).count).toBe(5);
  });
});

describe("chords", () => {
  test("a second chord shares its bar when there are parts", () => {
    const next = check(putChord(song("la ${Am}one two ${G}three"), 0, 7, "C"));
    expect(text(next)).toBe("|la ${Am}one ${C}two |${G}three|");
    expect(bars(next)).toBe("0 1");
  });
  test("in a plain song every chord is a bar", () => {
    const plain = song("la ${Am}one two", { timed: false });
    expect(text(check(putChord(plain, 0, 7, "C")))).toBe("la ${Am}one ${C}two");
    expect(text(check(putChord(plain, 0, 0, "C")))).toBe("${C}la ${Am}one two");
  });
  test("over words nobody played to yet", () => {
    const next = check(putChord(song("one two", { timed: false }), 0, 4, "G"));
    expect(text(next)).toBe("one ${G}two");
  });
  test("replaced and removed", () => {
    const next = replaceChord(song(VERSE), { cell: 1, mark: 0 }, "Em");
    expect(text(next)).toContain("two ${Em}three");
    expect(
      text(check(removeMark(song(VERSE), { cell: 1, mark: 0 }))),
    ).toContain("|two three |");
  });
  test("a bar without words keeps going when its chord goes", () => {
    const next = check(
      removeMark(song("|${Am} |${G} |${F} |"), { cell: 1, mark: 0 }),
    );
    expect(text(next)).toBe("|${Am} |${Am} |${F} |");
    expect(bars(next)).toBe("0 1 2");
  });
  test("dragged into another bar", () => {
    const next = check(
      moveChord(song(VERSE), { cell: 1, mark: 0 }, { cell: 2, pos: 2 }),
    );
    expect(text(next)).toContain("|two three |${F}fo${G}ur |");
    expect(bars(next)).toBe("0 1 2 3 4");
  });
});

describe("words", () => {
  test("chords stay over the words that did not change", () => {
    const next = check(setWords(song(VERSE), 1, "twenty three"));
    expect(text(next)).toContain("|twenty ${G}three |");
  });
  test("emptied words leave a bar with its chord", () => {
    const next = check(setWords(song("|${Am}a |b |"), 1, ""));
    expect(text(next)).toBe("|${Am}a |${Am} |");
  });
  test("a letter after the change moves with the text", () => {
    expect(movedPos("one two", "one or two", 4)).toBe(4);
    expect(movedPos("one two six", "one twelve six", 8)).toBe(11);
    expect(movedPos("abc", "abcd", 1)).toBe(1);
  });
});

test("a tab in the text that gets longer or shorter moves the bars after it", () => {
  const made = song(
    "|${Am}a |\n{start_of_alphatex}\n3.3.1 | 5.3.1\n{end_of_alphatex}\n|${G}b |",
  );
  expect(bars(made)).toBe("0 1 2 3");
  const put = (...source: string[]) =>
    check(setTab(made, 0, 1, source, parseAlphaTex(source).block));
  expect(bars(put("3.3.1 | 5.3.1 | 7.3.1"))).toBe("0 1 2 - 3");
  expect(starts(put("3.3.1 | 5.3.1 | 7.3.1"))).toEqual([0, 2, 4, 5, 6, 8]);
  expect(bars(put("3.3.1"))).toBe("0 1 3");
  expect(bars(put("7.3.1 | 5.3.1"))).toBe("0 1 2 3");
  expect(bars(put(""))).toBe("0 3");
});

test("untouched lines and sections stay the same objects", () => {
  const made = song(VERSE);
  const next = replaceChord(made, { cell: 0, mark: 0 }, "Dm");
  expect(next.doc.sections[1]).toBe(made.doc.sections[1] as never);
  expect(next.parts).toBe(made.parts);
});
