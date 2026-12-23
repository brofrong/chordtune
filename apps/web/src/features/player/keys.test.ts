import { describe, expect, test } from "bun:test";

import { type KeyTarget, ownsSpaceKey } from "./keys";

const target = (
  tagName: string,
  attributes: Record<string, string> = {},
): KeyTarget => ({
  tagName,
  getAttribute: (name) => attributes[name] ?? null,
});

describe("ownsSpaceKey", () => {
  test("controls keep Space for themselves", () => {
    expect(ownsSpaceKey(target("BUTTON"))).toBe(true);
    expect(ownsSpaceKey(target("TEXTAREA"))).toBe(true);
    expect(ownsSpaceKey(target("A", { href: "/songs" }))).toBe(true);
    expect(ownsSpaceKey(target("SPAN", { role: "switch" }))).toBe(true);
  });

  test("the page and the position slider leave it to the song", () => {
    expect(ownsSpaceKey(null)).toBe(false);
    expect(ownsSpaceKey(target("BODY"))).toBe(false);
    expect(ownsSpaceKey(target("INPUT", { type: "range" }))).toBe(false);
  });
});
