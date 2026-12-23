import { describe, expect, test } from "bun:test";

import { parse } from "@chordtune/chord-sheet";

import { commit, redo, startHistory, undo } from "./history";
import { chordChoices, guessKey } from "./key-chords";

describe("history", () => {
  test("undo and redo", () => {
    let history = commit(commit(startHistory(1), 2), 3);
    history = undo(history);
    expect(history.present).toBe(2);
    expect(redo(history).present).toBe(3);
    expect(undo(undo(undo(history))).present).toBe(1);
  });
  test("typing is undone as one step", () => {
    let history = startHistory("");
    history = commit(history, "a", "title", 1000);
    history = commit(history, "ab", "title", 1200);
    history = commit(history, "abc", "title", 9000);
    expect(undo(history).present).toBe("ab");
    expect(undo(undo(history)).present).toBe("");
  });
  test("a new edit forgets what was undone", () => {
    const history = commit(undo(commit(startHistory(1), 2)), 5);
    expect(redo(history).present).toBe(5);
  });
});

describe("chords to choose from", () => {
  test("the key is heard from the chords", () => {
    expect(guessKey(["Am", "G", "F", "Dm"])).toEqual({ root: 9, minor: true });
    expect(guessKey(["G", "D", "Em", "C"])).toEqual({ root: 7, minor: false });
  });
  test("the song's own come first, spelled its way", () => {
    const { doc } = parse("${Hm}a ${F#}b ${Hm}c ${G}d");
    const { used, fitting } = chordChoices(doc, "");
    expect(used).toEqual(["Hm", "F#", "G"]);
    expect(fitting).toEqual(["D", "Em", "F#m", "A"]);
  });
  test("a written key decides", () => {
    const { doc } = parse("${C}a");
    expect(chordChoices(doc, "F").fitting).toContain("A#");
  });
});
