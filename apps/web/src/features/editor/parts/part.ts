import {
  type Diagnostic,
  parsePart,
  partNotation,
  serializePart,
  type SongPart,
  type TabBar,
} from "@chordtune/chord-sheet";

import { barTicks, emptyBar } from "./notes";

/**
 * A part while it is edited: bars instead of the source, one for every bar of the song. `source`
 * stays until the first edit, so an untouched part is saved exactly as it came.
 */
export type EditPart = Omit<SongPart, "source"> & {
  tempo: number | null;
  time: [number, number];
  bars: TabBar[];
  source: string | null;
};

const clean = (bar: TabBar): TabBar =>
  bar.repeatOpen || bar.repeatClose !== null
    ? { ...bar, repeatOpen: false, repeatClose: null }
    : bar;

/** Repeats are written out: bar N of the part is bar N of the song. */
export function editPart(part: SongPart): {
  part: EditPart;
  diagnostics: Diagnostic[];
} {
  const { block, diagnostics } = parsePart(part);
  const bars = block.playOrder.flatMap((index) => {
    const bar = block.bars[index];
    return bar ? [clean(bar)] : [];
  });
  return {
    part: { ...part, tempo: block.tempo, time: block.time, bars },
    diagnostics,
  };
}

const sources = new WeakMap<EditPart, string>();

export function partSource(part: EditPart): string {
  if (part.source !== null) {
    return part.source;
  }
  const known = sources.get(part);
  if (known !== undefined) {
    return known;
  }
  const { tempo, time, bars } = part;
  const source = serializePart(
    { tempo, time, bars, playOrder: bars.map((_, i) => i) },
    partNotation(part),
  );
  sources.set(part, source);
  return source;
}

export function songPart(part: EditPart): SongPart {
  const { tempo: _tempo, time: _time, bars: _bars, ...rest } = part;
  return { ...rest, source: partSource(part) };
}

export const barTime = (part: Pick<EditPart, "time">, bar?: TabBar) =>
  bar?.time ?? part.time;

export const ticksOf = (part: Pick<EditPart, "time">, bar?: TabBar) =>
  barTicks(barTime(part, bar));

/** The same part with at least `count` bars. */
export function padBars(part: EditPart, count: number): EditPart {
  if (part.bars.length >= count) {
    return part;
  }
  const missing = Array.from({ length: count - part.bars.length }, () =>
    emptyBar(part.time),
  );
  return { ...part, bars: [...part.bars, ...missing] };
}

export const withBars = (part: EditPart, bars: TabBar[]): EditPart => ({
  ...part,
  bars,
  source: null,
});

export const isEmptyBar = (bar: TabBar | undefined) =>
  !bar?.beats.some((beat) => beat.notes.length > 0 || beat.text);
