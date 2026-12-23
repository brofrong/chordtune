import { describe, expect, test } from "bun:test";

import type { Palette } from "@chordtune/api";

import { createPaletteSaver } from "./palette-saver";

function setup() {
  const stored = new Map<string, string>();
  const sent: Palette[] = [];
  const replies: ((ok: boolean) => void)[] = [];
  const state: { palette: Palette } = { palette: "plum" };
  const saver = createPaletteSaver({
    current: () => state.palette,
    send: (palette) => {
      sent.push(palette);
      return new Promise((resolve) => replies.push(resolve));
    },
    storage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => void stored.set(key, value),
      removeItem: (key) => void stored.delete(key),
    },
  });
  const reply = async (ok: boolean) => {
    replies.shift()?.(ok);
    await Bun.sleep(0);
  };
  return { saver, sent, state, reply };
}

describe("saving the scheme to the account", () => {
  test("quick changes go one after another and the last one wins", async () => {
    const { saver, sent, state, reply } = setup();
    state.palette = "rose";
    const first = saver.save("me");
    state.palette = "dusk";
    void saver.save("me");
    state.palette = "lavender";
    const last = saver.save("me");
    expect(sent).toEqual(["rose"]);

    await reply(true);
    expect(sent).toEqual(["rose", "lavender"]);
    expect(saver.isUnsynced("me")).toBe(true);

    await reply(true);
    expect(await Promise.all([first, last])).toEqual([true, true]);
    expect(sent).toHaveLength(2);
    expect(saver.isUnsynced("me")).toBe(false);
  });

  test("a failed save stays marked for this user only, and can be retried", async () => {
    const { saver, sent, state, reply } = setup();
    state.palette = "mint";
    const failed = saver.save("me");
    await reply(false);
    expect(await failed).toBe(false);
    expect(saver.isUnsynced("me")).toBe(true);
    expect(saver.isUnsynced("someone else")).toBe(false);

    const retried = saver.save("me");
    await reply(true);
    expect(await retried).toBe(true);
    expect(sent).toEqual(["mint", "mint"]);
    expect(saver.isUnsynced("me")).toBe(false);
  });
});
