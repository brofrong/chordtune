/** Where playback is, as a rule from the clock of the sound card to seconds of the song. */
export type Transport = {
  /** The moment `sec` sounds. */
  at: number;
  sec: number;
  speed: number;
  loop: { from: number; to: number } | null;
};

/** A stretch without jumps: `from` of the song sounds at `at`. */
export type Stretch = { at: number; from: number; to: number };

/** Seconds of the song that sound at `at`; before the start it waits there. */
export function songSecAt(transport: Transport, at: number): number {
  const played = Math.max(0, at - transport.at) * transport.speed;
  const sec = transport.sec + played;
  const { loop } = transport;
  if (!loop || !inLoop(transport) || sec < loop.to) {
    return sec;
  }
  return loop.from + ((sec - loop.to) % (loop.to - loop.from));
}

/** Started past the end of the loop, the song goes on to its own end. */
export function inLoop({ sec, loop }: Transport): boolean {
  return !!loop && loop.to - loop.from > 0.05 && sec < loop.to;
}

/** What sounds from `from` until `until`, cut where the loop jumps back. */
export function stretches(
  transport: Transport,
  from: number,
  until: number,
): Stretch[] {
  const { speed, loop } = transport;
  const result: Stretch[] = [];
  let at = Math.max(from, transport.at);
  while (at < until - 1e-9) {
    let sec = songSecAt(transport, at);
    let end = sec + (until - at) * speed;
    if (loop && inLoop(transport)) {
      // Rounding may land a hair before the jump.
      if (loop.to - sec < 1e-7) {
        sec = loop.from;
        end = sec + (until - at) * speed;
      }
      end = Math.min(end, loop.to);
    }
    result.push({ at, from: sec, to: end });
    at += (end - sec) / speed;
  }
  return result;
}
