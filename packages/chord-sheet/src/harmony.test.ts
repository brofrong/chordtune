import { describe, expect, test } from "bun:test";

import { addNote, chordsOfBar, emptyHarmony } from "./harmony";

const sound = (...pitches: number[]) => {
  const harmony = emptyHarmony();
  for (const pitch of pitches) {
    addNote(harmony, pitch, 1);
  }
  return harmony;
};

describe("chordsOfBar", () => {
  test("triads, with the bass as the root when two chords share the notes", () => {
    expect(chordsOfBar([sound(45, 52, 57, 60)])).toEqual(["Am"]);
    expect(chordsOfBar([sound(43, 47, 50, 55)])).toEqual(["G"]);
    // A C E G: Am7 over A, C over C.
    expect(chordsOfBar([sound(45, 45, 60, 64, 67)])).toEqual(["Am7"]);
    expect(chordsOfBar([sound(48, 48, 48, 64, 67, 67, 69)])).toEqual(["C"]);
  });

  test("a root and a fifth are a power chord", () => {
    expect(chordsOfBar([sound(40, 47, 52)])).toEqual(["E5"]);
  });

  test("two different halves are two chords, two alike are one", () => {
    const [am, g] = [sound(45, 52, 57, 60), sound(43, 47, 50, 55)];
    expect(chordsOfBar([am, g])).toEqual(["Am", "G"]);
    expect(chordsOfBar([am, am])).toEqual(["Am"]);
  });

  test("nothing and a lone note are no chord", () => {
    expect(chordsOfBar([emptyHarmony()])).toBeNull();
    expect(chordsOfBar([sound(45)])).toBeNull();
  });
});
