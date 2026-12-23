import { describe, expect, test } from "bun:test";

import {
  genresByName,
  genresOfAlbums,
  isRussian,
  withRussianRock,
} from "./genres";

describe("genresByName", () => {
  test.each([
    [
      ["панк-рок", "post-punk", "new wave", "Russian rock"],
      ["russian-rock", "rock", "punk"],
    ],
    [["horror punk"], ["punk"]],
    [["post-punk"], ["rock"]],
    [
      ["bard song", "chanson", "Russian chanson", "prose"],
      ["bard", "chanson"],
    ],
    [["rap rock"], ["rock", "rap"]],
    [["барокко"], []],
    [["synth-pop", "Britpop"], ["pop"]],
    [["poetry"], []],
  ] as const)("%j", (names, genres) => {
    expect(genresByName(names)).toEqual([...genres]);
  });
});

test("one album of another genre does not count", () => {
  expect(genresOfAlbums([152, 152, 152, 152, 132, 0])).toEqual(["rock"]);
  expect(genresOfAlbums([466])).toEqual(["folk"]);
  expect(genresOfAlbums([])).toEqual([]);
});

test("Russian rock is rock sung in Russian", () => {
  expect(withRussianRock(["punk"], true)).toEqual(["russian-rock", "punk"]);
  expect(withRussianRock(["punk"], false)).toEqual(["punk"]);
  expect(withRussianRock(["bard"], true)).toEqual(["bard"]);
});

test("isRussian", () => {
  expect(isRussian("Группа крови на рукаве")).toBe(true);
  expect(isRussian("Припев: when you were here before")).toBe(false);
  expect(isRussian("Обійми мене, обійми, і більше не відпускай")).toBe(false);
  expect(isRussian("")).toBe(false);
});
