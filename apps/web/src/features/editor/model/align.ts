import type { SongRecording, TabBar } from "@chordtune/chord-sheet";

import { barTicks, emptyBar, readBar, writeBar } from "../parts/notes";
import { barTime, type EditPart, padBars, withBars } from "../parts/part";

/** Where a bar of the edited song comes from; `null` is a new, empty bar. */
export type BarSource =
  null | { bar: number; half?: 0 | 1 } | { bars: [number, number] };

type Time = [number, number];
const MAX_NUMERATOR = 16;

const sameTime = (a: Time, b: Time) => a[0] === b[0] && a[1] === b[1];

function timed(part: EditPart, bar: TabBar, time: Time): TabBar {
  const { time: _time, ...rest } = bar;
  return sameTime(time, part.time) ? rest : { ...rest, time };
}

/** Two halves of a bar; the longer one goes first. */
export function splitTime([count, unit]: Time): [Time, Time] {
  return count > 1
    ? [
        [Math.ceil(count / 2), unit],
        [Math.floor(count / 2), unit],
      ]
    : [
        [1, unit * 2],
        [1, unit * 2],
      ];
}

function addTimes([a, unitA]: Time, [b, unitB]: Time): Time {
  let unit = Math.max(unitA, unitB);
  let count = (a * unit) / unitA + (b * unit) / unitB;
  while (count % 2 === 0 && unit > 4) {
    count /= 2;
    unit /= 2;
  }
  while (count > MAX_NUMERATOR && unit > 1) {
    count = Math.ceil(count / 2);
    unit /= 2;
  }
  return [Math.min(count, MAX_NUMERATOR), unit];
}

function half(part: EditPart, bar: TabBar, which: 0 | 1): TabBar {
  const time = barTime(part, bar);
  const [first, second] = splitTime(time);
  const read = readBar(bar, barTicks(time));
  const middle = barTicks(first);
  const [from, own] = which === 0 ? [0, first] : [middle, second];
  const ticks = barTicks(own);
  const notes = read.notes.flatMap((note) => {
    const start = Math.max(note.start, from) - from;
    const end = Math.min(note.end - from, ticks);
    return end > start && note.start < from + ticks
      ? [{ ...note, start, end, tie: note.tie || note.start < from }]
      : [];
  });
  const marks = read.marks
    .map((mark) => ({ ...mark, at: mark.at - from }))
    .filter(({ at }) => at >= 0 && at < ticks);
  return timed(part, writeBar({ ...read, ticks, notes, marks }), own);
}

function glue(part: EditPart, a: TabBar, b: TabBar): TabBar {
  const time = addTimes(barTime(part, a), barTime(part, b));
  const left = readBar(a, barTicks(barTime(part, a)));
  const right = readBar(b, barTicks(barTime(part, b)));
  const notes = [...left.notes];
  for (const note of right.notes) {
    const moved = {
      ...note,
      start: note.start + left.ticks,
      end: note.end + left.ticks,
    };
    const held =
      note.tie &&
      notes.find(
        (other) =>
          other.end === moved.start &&
          other.string === note.string &&
          other.pitch === note.pitch,
      );
    if (held) {
      held.end = moved.end;
    } else {
      notes.push({ ...moved, tie: false });
    }
  }
  return timed(
    part,
    writeBar({
      ticks: barTicks(time),
      notes,
      marks: [
        ...left.marks,
        ...right.marks.map((mark) => ({ ...mark, at: mark.at + left.ticks })),
      ],
    }),
    time,
  );
}

/** Notes held from a bar that is not there any more get their own attack. */
function untied(bar: TabBar): TabBar {
  const [first, ...rest] = bar.beats;
  if (!first?.notes.some((note) => note.tie)) {
    return bar;
  }
  return {
    ...bar,
    beats: [
      { ...first, notes: first.notes.map((note) => ({ ...note, tie: false })) },
      ...rest,
    ],
  };
}

const lastOf = (source: BarSource | undefined) =>
  !source
    ? null
    : "bars" in source
      ? source.bars[1]
      : source.half === 0
        ? null
        : source.bar;
const firstOf = (source: BarSource) =>
  !source
    ? null
    : "bars" in source
      ? source.bars[0]
      : source.half === 1
        ? null
        : source.bar;

export function alignPart(
  part: EditPart,
  sources: readonly BarSource[],
  before: number,
): EditPart {
  const padded = padBars(part, before);
  const empty = emptyBar(part.time);
  const at = (index: number) => padded.bars[index] ?? empty;
  const bars = sources.map((source, i) => {
    if (!source) {
      return emptyBar(part.time);
    }
    const bar =
      "bars" in source
        ? glue(part, at(source.bars[0]), at(source.bars[1]))
        : source.half === undefined
          ? at(source.bar)
          : half(part, at(source.bar), source.half);
    const first = firstOf(source);
    const previous = lastOf(sources[i - 1]);
    return first !== null && (previous === null || previous !== first - 1)
      ? untied(bar)
      : bar;
  });
  // Notes past the end of the song stay there.
  bars.push(...padded.bars.slice(before));
  return withBars(part, bars);
}

/** The longest run of growing times: these bars keep their place in the recording. */
function anchors(times: readonly (number | null)[]): boolean[] {
  const best: { length: number; previous: number }[] = [];
  let end = -1;
  times.forEach((time, i) => {
    let entry = { length: time === null ? 0 : 1, previous: -1 };
    if (time !== null) {
      for (let j = 0; j < i; j++) {
        const other = times[j] ?? null;
        const length = (best[j]?.length ?? 0) + 1;
        if (other !== null && other < time && length > entry.length) {
          entry = { length, previous: j };
        }
      }
    }
    best.push(entry);
    if (entry.length > (best[end]?.length ?? 0)) {
      end = i;
    }
  });
  const kept = times.map(() => false);
  for (let i = end; i >= 0; i = best[i]?.previous ?? -1) {
    kept[i] = true;
  }
  return kept;
}

const isIdentity = (sources: readonly BarSource[], before: number) =>
  sources.length === before &&
  sources.every(
    (source, i) =>
      source &&
      "bar" in source &&
      source.half === undefined &&
      source.bar === i,
  );

/**
 * Bars that were in the recording keep their place in it. A new or a moved bar shares the time of
 * the bar before it, so everything after stays with the sound.
 */
export function alignRecording(
  recording: SongRecording,
  sources: readonly BarSource[],
  before: number,
): SongRecording {
  const { barStarts } = recording;
  if (barStarts.length < 2 || sources.length === 0) {
    return recording;
  }
  const known = barStarts.length - 1;
  const average = ((barStarts[known] ?? 0) - (barStarts[0] ?? 0)) / known || 1;
  const startOf = (bar: number): number =>
    barStarts[bar] ?? (barStarts[known] ?? 0) + (bar - known) * average;
  const endOf = (bar: number) => startOf(bar + 1);

  const spans = sources.map((source) => {
    if (!source) {
      return null;
    }
    if ("bars" in source) {
      return { from: startOf(source.bars[0]), to: endOf(source.bars[1]) };
    }
    const from = startOf(source.bar);
    const to = endOf(source.bar);
    const middle = (from + to) / 2;
    return source.half === undefined
      ? { from, to }
      : source.half === 0
        ? { from, to: middle }
        : { from: middle, to };
  });
  const kept = anchors(spans.map((span) => span?.from ?? null));
  const starts: number[] = Array.from({ length: sources.length + 1 }, () => 0);
  const share = (from: number, to: number, start: number, end: number) => {
    for (let i = from; i < to; i++) {
      starts[i] = start + ((end - start) * (i - from)) / (to - from);
    }
  };
  const places = kept.flatMap((is, i) => (is ? [i] : []));
  const [first] = places;
  const last = places.at(-1);
  if (first === undefined || last === undefined) {
    share(0, sources.length + 1, startOf(0), endOf(before));
    return { ...recording, barStarts: starts };
  }
  const time = (i: number) => spans[i]?.from ?? 0;
  // Bars before the first known one take the silence before it, or a part of its time.
  if (first > 0) {
    const room = Math.min(time(first), first * average);
    if (room > 0.01 * first) {
      share(0, first, time(first) - room, time(first));
    } else {
      const next = places[1];
      const end = next === undefined ? (spans[first]?.to ?? 0) : time(next);
      share(0, next ?? first + 1, time(first), end);
    }
  }
  places.forEach((place, i) => {
    if (i === 0 && starts[place]) {
      return;
    }
    const next = places[i + 1];
    if (next !== undefined) {
      share(place, next, time(place), time(next));
    }
  });
  const end = spans[last]?.to ?? 0;
  starts[last] ||= time(last);
  for (let i = last + 1; i <= sources.length; i++) {
    starts[i] = end + (i - last - 1) * average;
  }
  return { ...recording, barStarts: starts };
}

/** Moves the bars of all parts and of the recording the way the bars of the song moved. */
export function alignSong<
  T extends { parts: EditPart[]; recording: SongRecording | null },
>(song: T, sources: readonly BarSource[], before: number): T {
  if (isIdentity(sources, before)) {
    return song;
  }
  return {
    ...song,
    parts: song.parts.map((part) => alignPart(part, sources, before)),
    recording:
      song.recording && alignRecording(song.recording, sources, before),
  };
}
