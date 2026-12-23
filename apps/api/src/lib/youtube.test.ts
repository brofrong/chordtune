import { expect, test } from "bun:test";

import { youtubeId } from "./youtube";

const ID = "xJsf3LuiAmg";

test("reads every form of a YouTube link", () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?list=RD1&v=${ID}&t=12s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}&si=abc`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `  youtube.com/watch?v=${ID} `,
  ]) {
    expect(youtubeId(link)).toBe(ID);
  }
});

test("refuses everything else", () => {
  for (const link of [
    "",
    "creep radiohead",
    "https://www.youtube.com/",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/playlist?list=PL123",
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evil.example/?u=https://youtu.be/${ID}`,
    `http://127.0.0.1:4100/watch?v=${ID}`,
  ]) {
    expect(youtubeId(link)).toBeNull();
  }
});
