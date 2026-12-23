import { describe, expect, test } from "bun:test";

import {
  analyzerSettings,
  DEFAULT_SETTINGS,
  OWN_TUNING_ID,
  resolveTuning,
  sanitizeSettings,
} from "./settings";

const OWN = [38, 45, 50, 55, 57, 62];

describe("sanitizeSettings", () => {
  test("rubbish gives the defaults", () => {
    for (const value of [null, 5, "x", {}, { instrument: "tuba", a4: 900 }]) {
      expect(sanitizeSettings(value)).toEqual(DEFAULT_SETTINGS);
    }
  });

  test("settings saved before own tunings existed still load", () => {
    expect(
      sanitizeSettings({ instrument: "bass", tuningId: "standard", a4: 442 }),
    ).toEqual({ ...DEFAULT_SETTINGS, instrument: "bass", a4: 442 });
  });

  test("a tuning of another instrument falls back to the standard one", () => {
    expect(
      sanitizeSettings({ instrument: "bass", tuningId: "dadgad" }).tuningId,
    ).toBe("standard");
  });

  test("an own tuning survives saving and loading", () => {
    const saved = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      tuningId: OWN_TUNING_ID,
      own: { guitar: OWN },
    });
    expect(saved.tuningId).toBe(OWN_TUNING_ID);
    expect(sanitizeSettings(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  test("broken own strings are dropped, with the choice of them", () => {
    for (const strings of [[40, 45], [40.5, 45, 50], [40, 45, 500], "EADGBE"]) {
      const settings = sanitizeSettings({
        tuningId: OWN_TUNING_ID,
        own: { guitar: strings },
      });
      expect(settings.own).toEqual({});
      expect(settings.tuningId).toBe("standard");
    }
  });
});

test("own strings belong to one instrument", () => {
  const own = { guitar: OWN };
  expect(
    resolveTuning({ instrument: "guitar", tuningId: OWN_TUNING_ID, own })
      .strings,
  ).toEqual(OWN);
  expect(
    resolveTuning({ instrument: "bass", tuningId: OWN_TUNING_ID, own }).id,
  ).toBe("standard");
});

test("the analyzer listens low enough for a low own string", () => {
  const tuning = resolveTuning({
    instrument: "guitar",
    tuningId: OWN_TUNING_ID,
    own: { guitar: [28, 45, 50, 55, 59, 64] },
  });
  expect(analyzerSettings(tuning, DEFAULT_SETTINGS).minHz).toBeLessThan(41.2);
});
