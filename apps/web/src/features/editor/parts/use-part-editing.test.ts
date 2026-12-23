import { expect, test } from "bun:test";

import { inside } from "./use-part-editing";

test("a cursor whose bar was undone stays in the last bar", () => {
  expect(inside({ bar: 6, tick: 480, voice: 3 }, 4)).toEqual({
    bar: 3,
    tick: 0,
    voice: 3,
  });
  const here = { bar: 3, tick: 480 };
  expect(inside(here, 4)).toBe(here);
  expect(inside({ bar: 2, tick: 0 }, 0)).toEqual({ bar: 0, tick: 0 });
});
