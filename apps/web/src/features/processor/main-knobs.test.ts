import { expect, test } from "bun:test";

import { FX_MODULES, fxParamList, type FxType } from "@chordtune/audio";

import { isMainKnob } from "./main-knobs";

/** What `device-panel` draws in its own way or never shows together. */
const APART: Partial<Record<FxType, string>> = {
  cabinet: "mic",
  wah: "position",
};

test("a phone shows two to four knobs of every device", () => {
  for (const type of Object.keys(FX_MODULES) as FxType[]) {
    const shown = fxParamList(type).filter(
      ({ kind, id }) =>
        kind === "number" && id !== APART[type] && isMainKnob(type, id),
    );
    expect([type, shown.length >= 2 && shown.length <= 4]).toEqual([
      type,
      true,
    ]);
  }
});
