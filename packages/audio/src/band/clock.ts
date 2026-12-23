import {
  barBeats,
  barQuarters,
  type Rhythm,
  tabQuarters,
  type TimelineEvent,
} from "@chordtune/chord-sheet";

/**
 * Seconds of the recording where `bar` (fractional) starts. `barStarts` holds the start of every
 * bar and the end of the last. Outside of them the nearest bar goes on at its own length, so a
 * bar before 0 is the seconds before the first one.
 */
export function secAtBar(barStarts: readonly number[], bar: number): number {
  const last = barStarts.length - 1;
  if (last < 1) {
    return barStarts[0] ?? 0;
  }
  const i = Math.min(last - 1, Math.max(0, Math.floor(bar)));
  return barStarts[i] + (bar - i) * (barStarts[i + 1] - barStarts[i]);
}

/** The bar (fractional) that sounds at `sec` of the recording; the inverse of `secAtBar`. */
export function barAtSec(barStarts: readonly number[], sec: number): number {
  const last = barStarts.length - 1;
  if (last < 1) {
    return 0;
  }
  const i = Math.min(last - 1, segmentAt(barStarts, sec));
  return i + (sec - barStarts[i]) / (barStarts[i + 1] - barStarts[i]);
}

/** Index of the last value not above `at`, 0 when there is none. */
export function segmentAt(sorted: readonly number[], at: number): number {
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (sorted[middle] <= at) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** Turns bars of the song into seconds at normal speed and back. */
export type BandClock = {
  durationBars: number;
  durationSec: number;
  secAtBar: (bar: number) => number;
  barAtSec: (sec: number) => number;
};

/** A stretch of the song in one meter. */
export type Meter = { bar: number; time: readonly [number, number] };

export type SongTime = {
  clock: BandClock;
  meters: readonly Meter[];
  /** Length of the text in bars, without what parts play after it. */
  textBars: number;
};

/**
 * The song's own time: tempo of each section, meter of each rhythm. `partBars` and `partTime` are
 * the longest part's; it may outlast the text, and gives the meter where no rhythm is written.
 */
export function songTime(
  events: readonly TimelineEvent[],
  rhythms: readonly Rhythm[],
  {
    bpm,
    partBars = 0,
    partTime,
    odd,
  }: {
    bpm: number;
    partBars?: number;
    partTime?: readonly [number, number];
    /** Bars that the parts write in another meter, as a bar of 2/4 in a 4/4 song. */
    odd?: ReadonlyMap<number, readonly [number, number]>;
  },
): SongTime {
  const bars = [0];
  const secs = [0];
  const meters: Meter[] = [];
  let barSec = 0;
  for (const event of events) {
    const time = meterOf(event, rhythms, partTime);
    const tempo = event.tempo ?? bpm;
    const quarters =
      event.kind === "tab"
        ? tabQuarters(event.block)
        : event.length * barQuarters([...time]);
    const sec = (quarters * 60) / tempo;
    bars.push(event.start + event.length);
    secs.push(secs[secs.length - 1] + sec);
    barSec = sec / event.length;
    const meter = meters.at(-1);
    if (!meter || meter.time[0] !== time[0] || meter.time[1] !== time[1]) {
      meters.push({ bar: event.start, time });
    }
  }
  const textBars = bars[bars.length - 1];
  if (!meters.length) {
    meters.push({ bar: 0, time: partTime ?? [4, 4] });
    barSec = (barQuarters([...meters[0].time]) * 60) / bpm;
  }
  const durationBars = Math.max(textBars, partBars);
  if (durationBars > textBars || bars.length === 1) {
    const extra = Math.max(durationBars - textBars, 1);
    bars.push(textBars + extra);
    secs.push(secs[secs.length - 1] + extra * barSec);
  }
  if (odd?.size) {
    changeBars(odd, { bars, secs, meters });
  }
  return {
    meters,
    textBars,
    clock: {
      durationBars,
      durationSec: between(bars, secs, durationBars),
      secAtBar: (bar) => between(bars, secs, bar),
      barAtSec: (sec) => between(secs, bars, sec),
    },
  };
}

/** Gives single bars their own meter and, at the same tempo, their own length. */
function changeBars(
  odd: ReadonlyMap<number, readonly [number, number]>,
  song: { bars: number[]; secs: number[]; meters: Meter[] },
) {
  const base = { bars: [...song.bars], secs: [...song.secs] };
  const end = base.bars[base.bars.length - 1];
  const points = [...new Set([...base.bars, ...wholeBars(end)])].sort(
    (a, b) => a - b,
  );
  const meterAt = (bar: number) =>
    song.meters.findLast((meter) => meter.bar <= bar + 1e-6) ?? song.meters[0];
  let sec = 0;
  const secs = [0];
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1], points[i]];
    const change = odd.get(Math.floor(from + 1e-6));
    const scale = change
      ? barQuarters([...change]) / barQuarters([...meterAt(from).time])
      : 1;
    sec +=
      (between(base.bars, base.secs, to) -
        between(base.bars, base.secs, from)) *
      scale;
    secs.push(sec);
  }
  const meters: Meter[] = [];
  for (const bar of wholeBars(end)) {
    if (bar < end) {
      meters.push({ bar, time: odd.get(bar) ?? meterAt(bar).time });
    }
  }
  song.bars.splice(0, Infinity, ...points);
  song.secs.splice(0, Infinity, ...secs);
  song.meters.splice(0, Infinity, ...meters);
}

const wholeBars = (end: number) =>
  Array.from({ length: Math.ceil(end) }, (_, bar) => bar);

/** The value of `to` where `from` is `x`; past the ends the last stretch goes on. */
function between(from: readonly number[], to: readonly number[], x: number) {
  const i = Math.min(from.length - 2, segmentAt(from, x));
  return (
    to[i] + ((x - from[i]) * (to[i + 1] - to[i])) / (from[i + 1] - from[i])
  );
}

/** The time of the original recording. */
export function recordingClock(
  barStarts: readonly number[],
  durationBars: number,
): BandClock {
  return {
    durationBars,
    durationSec: secAtBar(barStarts, durationBars),
    secAtBar: (bar) => secAtBar(barStarts, bar),
    barAtSec: (sec) => barAtSec(barStarts, sec),
  };
}

function meterOf(
  event: TimelineEvent,
  rhythms: readonly Rhythm[],
  fallback: readonly [number, number] = [4, 4],
): readonly [number, number] {
  if (event.kind === "tab") {
    return event.block.time;
  }
  const rhythm = rhythms.find(({ key }) => key === event.rhythm);
  if (!rhythm) {
    return fallback;
  }
  return rhythm.time === "6/8" ? [6, 8] : [barBeats(rhythm.time), 4];
}

export type Click = { time: number; accent: boolean };

/** Metronome clicks from bar `from` up to `to`, in seconds of the clock. */
export function clicks(
  { meters }: Pick<SongTime, "meters">,
  clock: Pick<BandClock, "secAtBar">,
  from: number,
  to: number,
): Click[] {
  const result: Click[] = [];
  let m = 0;
  for (let bar = Math.floor(from); bar < to; bar++) {
    while (m + 1 < meters.length && meters[m + 1].bar <= bar + 1e-6) {
      m++;
    }
    const [beats, unit] = meters[m].time;
    for (let beat = 0; beat < beats; beat++) {
      const at = bar + beat / beats;
      if (at >= from - 1e-6 && at < to - 1e-6) {
        result.push({
          time: clock.secAtBar(at),
          // In 6/8 the bar falls into two halves.
          accent:
            beat === 0 || (unit === 8 && beats % 3 === 0 && beat % 3 === 0),
        });
      }
    }
  }
  return result;
}
