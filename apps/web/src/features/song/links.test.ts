import { describe, expect, test } from "bun:test";

import { artistHref, songHref, versionHref, wikipediaUrl } from "./links";

test("a song has one address, each arrangement of it one more", () => {
  const song = { id: "a", artistSlug: "kino", songSlug: "zvezda" };
  expect(songHref(song, false)).toBe("/songs/kino/zvezda");
  expect(versionHref(song, false)).toEqual({
    pathname: "/songs/kino/zvezda",
    query: { v: "a" },
  });
  expect(songHref(song, true)).toMatchObject({ query: { id: "a" } });
  expect(versionHref(song, true)).toMatchObject({ query: { v: "a" } });
});

describe("artistHref", () => {
  test("a page per artist on the web, the slug in the query in the app", () => {
    expect(artistHref({ slug: "kino" }, false)).toBe("/artists/kino");
    expect(artistHref({ slug: "kino" }, true)).toEqual({
      pathname: "/artist",
      query: { slug: "kino" },
    });
  });
});

describe("wikipediaUrl", () => {
  test("points at the article in its language", () => {
    expect(wikipediaUrl({ lang: "ru", title: "Кино (группа)" })).toBe(
      `https://ru.wikipedia.org/wiki/${encodeURIComponent("Кино_(группа)")}`,
    );
  });
});
