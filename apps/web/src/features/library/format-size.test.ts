import { expect, test } from "bun:test";

import { formatSize } from "./format-size";

test("formatSize", () => {
  const plain = (bytes: number, locale: string) =>
    formatSize(bytes, locale).replace(/\s/g, " ");
  expect(plain(120, "ru")).toBe("1 кБ");
  expect(plain(48_200, "en")).toBe("48 kB");
  expect(plain(3_240_000, "ru")).toBe("3,2 МБ");
  expect(plain(32_400_000, "en")).toBe("32 MB");
});
