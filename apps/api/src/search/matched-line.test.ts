import { expect, test } from "bun:test";

import { matchedLine } from ".";

const LYRICS = "When you were here before\nНе мог взглянуть в глаза\nYou float";

/** Positions as Meilisearch gives them: in bytes. */
function at(word: string) {
  return {
    start: Buffer.byteLength(LYRICS.slice(0, LYRICS.indexOf(word))),
    length: Buffer.byteLength(word),
  };
}

test("the line with most of the match", () => {
  expect(
    matchedLine(LYRICS, { lyrics: [at("в"), at("взглянуть"), at("You")] }),
  ).toBe("Не мог взглянуть в глаза");
  expect(matchedLine(LYRICS, { lyrics: [at("float")] })).toBe("You float");
});

test("nothing when the title or the artist matched, or nothing did", () => {
  expect(
    matchedLine(LYRICS, { lyrics: [at("You")], title: [at("You")] }),
  ).toBeUndefined();
  expect(matchedLine(LYRICS, undefined)).toBeUndefined();
});
