import { describe, expect, test } from "bun:test";

import { songSecAt, stretches, type Transport } from "./transport";

const at = (more: Partial<Transport> = {}): Transport => ({
  at: 100,
  sec: 0,
  speed: 1,
  loop: null,
  ...more,
});

describe("transport", () => {
  test("waits for the start and then runs at the speed", () => {
    expect(songSecAt(at({ sec: 3 }), 90)).toBe(3);
    expect(songSecAt(at({ sec: 3, speed: 0.5 }), 104)).toBe(5);
  });

  test("goes round a loop", () => {
    const loop = at({ sec: 5, loop: { from: 4, to: 6 } });
    expect(songSecAt(loop, 100.5)).toBe(5.5);
    expect(songSecAt(loop, 101)).toBe(4);
    expect(songSecAt(loop, 104.5)).toBe(5.5);
  });

  test("comes to a loop from before it, and leaves one behind", () => {
    expect(songSecAt(at({ loop: { from: 4, to: 6 } }), 107)).toBe(5);
    expect(songSecAt(at({ sec: 7, loop: { from: 4, to: 6 } }), 107)).toBe(14);
  });

  test("cuts time where the loop jumps, without gaps", () => {
    const loop = at({ sec: 5, speed: 2, loop: { from: 4, to: 6 } });
    expect(stretches(loop, 99, 102)).toEqual([
      { at: 100, from: 5, to: 6 },
      { at: 100.5, from: 4, to: 6 },
      { at: 101.5, from: 4, to: 5 },
    ]);
  });

  test("small windows of a long loop cover every moment once", () => {
    const loop = at({ sec: 0.3, speed: 0.7, loop: { from: 0, to: 1.7 } });
    let heard = 0;
    for (let i = 0; i < 4000; i++) {
      for (const { from, to } of stretches(
        loop,
        100 + i * 0.05,
        100.05 + i * 0.05,
      )) {
        // A note at the very start of the loop.
        if (from - 1e-6 <= 0 && 0 < to - 1e-6) {
          heard++;
        }
      }
    }
    expect(heard).toBe(Math.floor((200 * 0.7 + 0.3) / 1.7));
  });

  test("a loop of nothing is no loop", () => {
    expect(songSecAt(at({ loop: { from: 1, to: 1 } }), 105)).toBe(5);
  });
});
