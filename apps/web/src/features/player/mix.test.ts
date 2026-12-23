import { beforeEach, describe, expect, test } from "bun:test";

import type { TrackSettings } from "@chordtune/audio/browser";
import type { SongPart } from "@chordtune/chord-sheet";

import { Mix, stemOf } from "./mix";

const parts = [
  { id: "g1", instrument: "guitar" },
  { id: "g2", instrument: "guitar" },
  { id: "b", instrument: "bass" },
] as SongPart[];

let band: Record<string, TrackSettings>;
let mix: Mix;
const load = () => {
  band = {
    chords: { muted: true },
    g1: { muted: false },
    g2: { muted: false },
    "stem:guitar": { muted: false },
  };
  mix.start(
    Object.entries(band).map(([id, { muted = false }]) => ({ id, muted })),
  );
};

beforeEach(() => {
  mix = new Mix((id, settings) => {
    band[id] = { ...band[id], ...settings };
  });
  load();
});

describe("the part played by the guitarist", () => {
  test("is heard in the stem of its instrument", () => {
    expect(stemOf(parts, "g2")).toBe("stem:guitar");
    expect(stemOf(parts, "b")).toBe("stem:bass");
    expect(stemOf(parts, "chords")).toBe("stem:guitar");
    expect(stemOf(parts, "gone")).toBeNull();
  });

  test("goes silent and comes back as it was", () => {
    mix.set("g1", { volume: 0.4 });
    mix.silence(["g1", "stem:guitar"]);
    expect(band.g1).toMatchObject({ muted: true, volume: 0.4 });
    expect(band["stem:guitar"]).toMatchObject({ muted: true });
    expect(band.g2).toEqual({ muted: false });
    mix.silence([]);
    expect(band.g1).toMatchObject({ muted: false, volume: 0.4 });
    expect(band["stem:guitar"]).toMatchObject({ muted: false });
  });

  test("a part that was off or alone stays so afterwards", () => {
    mix.set("g1", { solo: true });
    mix.silence(["g1"]);
    expect(band.g1).toMatchObject({ muted: true, solo: false });
    mix.silence(["chords"]);
    expect(band.g1).toMatchObject({ muted: false, solo: true });
    mix.silence([]);
    expect(band.chords).toMatchObject({ muted: true });
  });

  test("stays silent whatever is set, and the change is heard later", () => {
    mix.silence(["g1", "stem:guitar"]);
    mix.set("g1", { muted: false, solo: true, volume: 0.2 });
    // The other guitar shares the stem.
    mix.set("stem:guitar", { muted: false, volume: 0.7 });
    expect(band.g1).toMatchObject({ muted: true, solo: false, volume: 0.2 });
    expect(band["stem:guitar"]).toMatchObject({ muted: true });
    mix.silence([]);
    expect(band.g1).toMatchObject({ muted: false, solo: true });
    expect(band["stem:guitar"]).toMatchObject({ muted: false, volume: 0.7 });
  });

  test("a new version of the song keeps it silent", () => {
    mix.silence(["g1"]);
    load();
    expect(band.g1).toMatchObject({ muted: true });
    mix.silence([]);
    expect(band.g1).toMatchObject({ muted: false });
  });
});
