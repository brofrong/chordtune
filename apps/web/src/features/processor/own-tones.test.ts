import { describe, expect, test } from "bun:test";

import {
  drop,
  merge,
  NO_TONES,
  type OwnTone,
  put,
  readOwnTones,
  sent,
} from "./own-tones";
import { firstTone } from "./tone";

const tone = (id: string, updatedAt: number, name = id): OwnTone => ({
  id,
  name,
  rig: firstTone().rig,
  updatedAt,
});
const names = ({ tones }: { tones: readonly OwnTone[] }) =>
  tones.map(({ name }) => name);

describe("own tones here and in the account", () => {
  test("a tone saved offline is kept and waits to be sent", () => {
    const own = merge(put(NO_TONES, tone("a", 5)), [tone("b", 3)]);
    expect(names(own)).toEqual(["a", "b"]);
    expect(own.unsent).toEqual(["a"]);
    expect(sent(own, "a").unsent).toEqual([]);
  });

  test("the newer copy wins", () => {
    const own = put(NO_TONES, tone("a", 5, "here"));
    expect(names(merge(own, [tone("a", 9, "there")]))).toEqual(["there"]);
    expect(names(merge(own, [tone("a", 2, "there")]))).toEqual(["here"]);
  });

  test("a removed tone does not come back from the account", () => {
    const own = drop(put(NO_TONES, tone("a", 5)), "a");
    const merged = merge(own, [tone("a", 5)]);
    expect(names(merged)).toEqual([]);
    expect(merged.removed).toEqual(["a"]);
    expect(merge(merged, []).removed).toEqual([]);
  });

  test("a tone removed on another device goes here too", () => {
    const own = sent(put(NO_TONES, tone("a", 5)), "a");
    expect(names(merge(own, []))).toEqual([]);
  });

  test("survives the storage, rubbish does not", () => {
    const own = put(NO_TONES, tone("a", 5));
    expect(names(readOwnTones(JSON.parse(JSON.stringify(own))))).toEqual(["a"]);
    expect(readOwnTones({ tones: [1, { id: "x" }], unsent: "no" })).toEqual(
      NO_TONES,
    );
  });
});
