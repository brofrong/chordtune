import {
  type PartNotation,
  partNotation,
  type TabBar,
} from "@chordtune/chord-sheet";

import {
  barTicks,
  type GridNote,
  NO_PROPS,
  readBar,
  voiceOf,
  writeBar,
} from "./notes";
import { type EditPart, padBars, ticksOf, withBars } from "./part";

export const MAX_FRET = 24;
const MAX_MIDI = 127;

/** Ticks from the start of the part. */
export type Span = { from: number; to: number };
export type Place = { bar: number; tick: number };
type Match = (note: GridNote) => boolean;
const ANY: Match = () => true;

const starts = new WeakMap<readonly TabBar[], number[]>();

/** Where every bar starts, and the end of the last one. */
export function barStarts(part: Pick<EditPart, "time" | "bars">): number[] {
  const known = starts.get(part.bars);
  if (known) {
    return known;
  }
  const result = [0];
  let at = 0;
  for (const bar of part.bars) {
    at += ticksOf(part, bar);
    result.push(at);
  }
  starts.set(part.bars, result);
  return result;
}

export function tickAt(part: EditPart, { bar, tick }: Place): number {
  return (barStarts(part)[bar] ?? 0) + tick;
}

export function placeAt(part: EditPart, tick: number): Place {
  const all = barStarts(part);
  let low = 0;
  let high = Math.max(0, all.length - 2);
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((all[middle] ?? 0) <= tick) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return { bar: low, tick: tick - (all[low] ?? 0) };
}

const localNotes = (part: EditPart, bar: number) =>
  readBar(
    part.bars[bar] ?? { beats: [], repeatOpen: false, repeatClose: null },
    ticksOf(part, part.bars[bar]),
  );

/** Notes of bars `first…last` on the scale of the part, tied pieces joined. */
function joined(part: EditPart, first: number, last: number): GridNote[] {
  const all = barStarts(part);
  const notes: GridNote[] = [];
  const sounding = new Map<number, GridNote>();
  for (let bar = first; bar <= last; bar++) {
    const offset = all[bar] ?? 0;
    for (const local of localNotes(part, bar).notes) {
      const note = {
        ...local,
        start: local.start + offset,
        end: local.end + offset,
      };
      const before = sounding.get(voiceOf(note));
      if (note.tie && before?.end === note.start) {
        before.end = note.end;
        before.effects = { ...before.effects, ...note.effects };
        continue;
      }
      notes.push(note);
      sounding.set(voiceOf(note), note);
    }
  }
  return notes;
}

const startsTied = (part: EditPart, bar: number) =>
  part.bars[bar]?.beats[0]?.notes.some((note) => note.tie) ?? false;

/** Bars the span touches, with the bars its first and last notes are tied to. */
function barsOf(part: EditPart, { from, to }: Span): [number, number] {
  let first = placeAt(part, from).bar;
  let last = placeAt(part, Math.max(from, to - 1)).bar;
  while (first > 0 && startsTied(part, first)) {
    first--;
  }
  while (startsTied(part, last + 1)) {
    last++;
  }
  return [first, last];
}

/** Notes that start in the span; a tied note counts once, with its whole length. */
export function notesIn(part: EditPart, span: Span): GridNote[] {
  const [first, last] = barsOf(part, span);
  return joined(part, first, last).filter(
    (note) => note.start >= span.from && note.start < span.to,
  );
}

/** What sounds at a tick, with the real starts of notes held from before. */
export function notesAt(part: EditPart, tick: number): GridNote[] {
  const [first, last] = barsOf(part, { from: tick, to: tick + 1 });
  return joined(part, first, last).filter(
    (note) => note.start <= tick && note.end > tick,
  );
}

/** A hit on a drum has no length of its own: it lasts until the next one. */
function drumLengths(notes: readonly GridNote[], ticks: number): GridNote[] {
  const onsets = [...new Set(notes.map((note) => note.start))].sort(
    (a, b) => a - b,
  );
  return notes.map((note) => ({
    ...note,
    end: onsets.find((onset) => onset > note.start) ?? ticks,
  }));
}

/** Reads the bars around the span as notes, changes them and writes back the bars that differ. */
function edit(
  part: EditPart,
  span: Span,
  change: (notes: GridNote[]) => GridNote[],
): EditPart {
  const all = barStarts(part);
  const total = all.at(-1) ?? 0;
  const [first, touched] = barsOf(part, {
    from: Math.max(0, span.from),
    to: Math.min(total, span.to),
  });
  const before = joined(part, first, touched);
  const after = change(before.map((note) => ({ ...note }))).filter(
    (note) => note.start < total && note.end > note.start,
  );
  const reach = Math.max(0, ...after.map((note) => note.end));
  let last = touched;
  while (last < part.bars.length - 1 && (all[last + 1] ?? 0) < reach) {
    last++;
    after.push(
      ...localNotes(part, last).notes.map((note) => ({
        ...note,
        start: note.start + (all[last] ?? 0),
        end: note.end + (all[last] ?? 0),
      })),
    );
  }

  const isDrums = part.instrument === "drums";
  let bars: TabBar[] | null = null;
  for (let bar = first; bar <= last; bar++) {
    const from = all[bar] ?? 0;
    const to = all[bar + 1] ?? from;
    const old = localNotes(part, bar);
    const notes = after
      .filter((note) => note.start < to && note.end > from)
      .map((note): GridNote => {
        const begins = note.start >= from;
        const ends = note.end <= to;
        const { hammer, slide, bend, vibrato } = note.effects;
        return {
          ...note,
          start: Math.max(0, note.start - from),
          end: Math.min(to, note.end) - from,
          tie: begins ? note.tie && note.start === from : true,
          effects: {
            ...(ends && hammer && { hammer }),
            ...(ends && slide && { slide }),
            ...(begins && bend && { bend }),
            ...(begins && vibrato && { vibrato }),
          },
          props: begins
            ? note.props
            : { ...note.props, text: null, syllable: null },
        };
      });
    if (sameNotes(notes, old.notes)) {
      continue;
    }
    bars ??= [...part.bars];
    bars[bar] = writeBar(
      {
        ...old,
        hits: isDrums,
        notes: isDrums ? drumLengths(notes, old.ticks) : notes,
      },
      part.bars[bar],
    );
  }
  return bars ? withBars(part, bars) : part;
}

const noteKey = (note: GridNote) =>
  JSON.stringify([
    note.start,
    note.end,
    note.tie,
    note.string,
    note.fret,
    note.pitch,
    note.effects.hammer,
    note.effects.slide,
    note.effects.bend,
    note.effects.vibrato,
    note.props.text,
    note.props.syllable,
    note.props.palmMute,
    note.props.letRing,
  ]);

function sameNotes(a: readonly GridNote[], b: readonly GridNote[]) {
  if (a.length !== b.length) {
    return false;
  }
  const keys = new Set(a.map(noteKey));
  return b.every((note) => keys.has(noteKey(note)));
}

export type Slot = {
  /** Ticks from the start of the bar. */
  start: number;
  end: number;
  /** What sounds; empty for a rest. */
  notes: GridNote[];
};

const slots = new WeakMap<TabBar, Slot[]>();

/** A bar as the beats a cursor walks over: notes, and rests joined into one. */
export function barSlots(bar: TabBar, ticks: number): Slot[] {
  const known = slots.get(bar);
  if (known) {
    return known;
  }
  const { notes } = readBar(bar, ticks);
  const edges = new Set([0, ticks]);
  for (const note of notes) {
    edges.add(note.start).add(note.end);
  }
  const sorted = [...edges].sort((a, b) => a - b);
  const result = sorted.slice(0, -1).map((start, i) => ({
    start,
    end: sorted[i + 1] ?? ticks,
    notes: notes.filter((note) => note.start <= start && note.end > start),
  }));
  slots.set(bar, result);
  return result;
}

export function slotAt(part: EditPart, { bar, tick }: Place): Slot {
  const current = part.bars[bar];
  const ticks = ticksOf(part, current);
  const found = current
    ? barSlots(current, ticks).find(
        (slot) => tick >= slot.start && tick < slot.end,
      )
    : undefined;
  return found ?? { start: 0, end: ticks, notes: [] };
}

export type Voice = { string: number; fret: number | "x" } | { pitch: number };

const newNote = (voice: Voice, start: number, end: number): GridNote => ({
  start,
  end,
  tie: false,
  string: "string" in voice ? voice.string : 0,
  fret: "string" in voice ? voice.fret : 0,
  ...("pitch" in voice && { pitch: voice.pitch }),
  effects: {},
  props: NO_PROPS,
});

const nextStart = (notes: readonly GridNote[], after: number, limit: number) =>
  Math.min(
    limit,
    ...notes.filter((note) => note.start > after).map((note) => note.start),
  );

/**
 * Puts a note at the cursor. On a beat with notes it joins them (or replaces the one on its
 * string); on a rest it takes the length of the tool, as far as the next note lets it.
 */
export function enterNote(
  part: EditPart,
  place: Place,
  voice: Voice,
  ticks: number,
  /** Exactly here and so long, over whatever else sounds: for a piano roll. */
  exact = false,
): EditPart {
  const slot = slotAt(part, place);
  const total = barStarts(part).at(-1) ?? 0;
  const at = tickAt(part, {
    bar: place.bar,
    tick: exact || slot.notes.length === 0 ? place.tick : slot.start,
  });
  return edit(part, { from: at, to: at + ticks }, (notes) => {
    const note = newNote(voice, at, at + ticks);
    const same = notes.find(
      (other) =>
        voiceOf(other) === voiceOf(note) && other.start <= at && other.end > at,
    );
    if (same && !exact) {
      // A held note changes as a whole, on both sides of the bar line.
      if ("fret" in voice) {
        same.fret = voice.fret;
      }
      return notes;
    }
    if (exact) {
      return [...notes, note];
    }
    note.end =
      slot.notes.length > 0
        ? tickAt(part, { bar: place.bar, tick: slot.end })
        : Math.min(at + ticks, nextStart(notes, at, total));
    if (slot.notes.length > 0) {
      const chord = notes.find((other) => other.start === at);
      note.end = chord?.end ?? note.end;
      note.props = chord
        ? { ...chord.props, syllable: null, text: null }
        : NO_PROPS;
    }
    return [...notes, note];
  });
}

export function removeNotes(
  part: EditPart,
  span: Span,
  match: Match = ANY,
): EditPart {
  return edit(part, span, (notes) =>
    notes.filter(
      (note) => note.start < span.from || note.start >= span.to || !match(note),
    ),
  );
}

/** Makes the notes that start in the span last `ticks`. One beat may cover the ones after it. */
export function setLength(
  part: EditPart,
  span: Span,
  ticks: number,
  match: Match = ANY,
): EditPart {
  const total = barStarts(part).at(-1) ?? 0;
  if (partNotation(part) === "pitches") {
    // Notes of a chord have their own lengths here and do not cover each other.
    return changeNotes(part, span, match, (note) => ({
      ...note,
      end: Math.min(total, note.start + ticks),
    }));
  }
  const own = notesIn(part, span);
  const onsets = new Set(own.map((note) => note.start));
  return edit(part, { from: span.from, to: span.to + ticks }, (notes) => {
    const inside = (note: GridNote) => onsets.has(note.start);
    if (onsets.size > 1) {
      return notes.map((note) =>
        inside(note)
          ? {
              ...note,
              end: Math.min(
                note.start + ticks,
                nextStart(notes, note.start, total),
              ),
            }
          : note,
      );
    }
    const [start = 0] = onsets;
    const end = Math.min(total, start + ticks);
    return notes
      .filter((note) => inside(note) || note.start < start || note.start >= end)
      .map((note) => (inside(note) ? { ...note, end } : note));
  });
}

/** Moves notes in time. They keep their length but do not run over the note after them. */
export function moveNotes(
  part: EditPart,
  span: Span,
  by: number,
  match: Match = ANY,
): EditPart {
  const total = barStarts(part).at(-1) ?? 0;
  const moving = notesIn(part, span).filter(match);
  if (
    by === 0 ||
    moving.length === 0 ||
    moving.some((note) => note.start + by < 0 || note.start + by >= total)
  ) {
    return part;
  }
  const chained = partNotation(part) === "frets";
  const ids = new Set(moving.map(noteId));
  return edit(
    part,
    {
      from: Math.min(span.from, span.from + by),
      to: Math.max(span.to, span.to + by),
    },
    (notes) => {
      const rest = notes.filter((note) => !ids.has(noteId(note)));
      const moved = notes
        .filter((note) => ids.has(noteId(note)))
        .map((note) => ({
          ...note,
          tie: false,
          start: note.start + by,
          end: note.end + by,
        }));
      if (chained) {
        for (const note of moved) {
          const together = rest.find((other) => other.start === note.start);
          note.end = together
            ? together.end
            : Math.min(note.end, nextStart(rest, note.start, total));
        }
        for (const other of rest) {
          const cut = moved.find(
            (note) => note.start > other.start && note.start < other.end,
          );
          if (cut) {
            other.end = cut.start;
          }
        }
      }
      return [...rest, ...moved];
    },
  );
}

const noteId = (note: GridNote) => `${note.start}:${voiceOf(note)}`;

const openString = (part: Pick<EditPart, "strings">, string: number) =>
  part.strings[part.strings.length - string];

/** Moves the pitch and stays on the same strings; `null` when a note would leave the neck. */
export function transposeNotes(
  part: EditPart,
  span: Span,
  semitones: number,
  match: Match = ANY,
): EditPart | null {
  let fits = true;
  const next = changeNotes(part, span, match, (note) => {
    if (note.pitch !== undefined) {
      const pitch = note.pitch + semitones;
      fits &&= pitch >= 0 && pitch <= MAX_MIDI;
      return { ...note, pitch };
    }
    if (note.fret === "x") {
      return note;
    }
    const fret = note.fret + semitones;
    fits &&= fret >= 0 && fret <= MAX_FRET;
    return { ...note, fret };
  });
  return fits ? next : null;
}

/** The same pitch on the string next to it: `1` towards the thin ones. */
export function changeString(
  part: EditPart,
  span: Span,
  towards: 1 | -1,
  match: Match = ANY,
): EditPart | null {
  const moving = new Set(notesIn(part, span).filter(match).map(noteId));
  let fits = true;
  const next = edit(part, span, (notes) => {
    const rest = new Set(
      notes.filter((note) => !moving.has(noteId(note))).map(noteId),
    );
    return notes.map((note) => {
      if (!moving.has(noteId(note))) {
        return note;
      }
      const string = note.string - towards;
      const from = openString(part, note.string);
      const to = openString(part, string);
      if (from === undefined || to === undefined) {
        fits = false;
        return note;
      }
      const fret = note.fret === "x" ? note.fret : note.fret + from - to;
      const moved = { ...note, string, fret };
      fits &&=
        !rest.has(noteId(moved)) &&
        (fret === "x" || (fret >= 0 && fret <= MAX_FRET));
      return moved;
    });
  });
  return fits ? next : null;
}

function changeNotes(
  part: EditPart,
  span: Span,
  match: Match,
  change: (note: GridNote) => GridNote,
): EditPart {
  const ids = new Set(notesIn(part, span).filter(match).map(noteId));
  return edit(part, span, (notes) =>
    notes.map((note) => (ids.has(noteId(note)) ? change(note) : note)),
  );
}

export type Effect =
  "hammer" | "slide" | "bend" | "vibrato" | "palmMute" | "letRing" | "dead";

const FULL_BEND = 4;
const HALF_BEND = 2;

export function hasEffect(note: GridNote, effect: Effect): boolean {
  switch (effect) {
    case "palmMute":
    case "letRing":
      return note.props[effect];
    case "dead":
      return note.fret === "x";
    default:
      return Boolean(note.effects[effect]);
  }
}

/** Switches an effect on, or off when every note has it. A bend goes full, half, off. */
export function toggleEffect(
  part: EditPart,
  span: Span,
  effect: Effect,
  match: Match = ANY,
): EditPart {
  const notes = notesIn(part, span).filter(match);
  const on = !notes.every((note) => hasEffect(note, effect));
  const deepest = Math.max(
    0,
    ...notes.map((note) => Math.max(0, ...(note.effects.bend ?? []))),
  );
  return changeNotes(part, span, match, (note) => {
    if (effect === "palmMute" || effect === "letRing") {
      return { ...note, props: { ...note.props, [effect]: on } };
    }
    if (effect === "dead") {
      return note.pitch === undefined ? { ...note, fret: on ? "x" : 0 } : note;
    }
    const { [effect]: _off, ...rest } = note.effects;
    if (effect === "bend") {
      const depth = on ? FULL_BEND : deepest > HALF_BEND ? HALF_BEND : 0;
      return {
        ...note,
        effects: depth ? { ...rest, bend: [0, depth] } : rest,
      };
    }
    return { ...note, effects: on ? { ...rest, [effect]: true } : rest };
  });
}

/**
 * Holds the note before instead of hitting again. On a rest it makes the beat before last through
 * the length of the tool. A note already held over the bar line gets its own attack back.
 */
export function tieBack(part: EditPart, place: Place, ticks: number): EditPart {
  const slot = slotAt(part, place);
  const at = tickAt(part, {
    bar: place.bar,
    tick: slot.notes.length > 0 ? slot.start : place.tick,
  });
  if (slot.start === 0 && slot.notes.some((note) => note.tie)) {
    return edit(part, { from: at, to: at + 1 }, (notes) =>
      notes.flatMap((note) =>
        note.start < at && note.end > at
          ? [
              { ...note, end: at },
              { ...note, start: at, tie: false },
            ]
          : [{ ...note, tie: note.start === at ? false : note.tie }],
      ),
    );
  }
  const total = barStarts(part).at(-1) ?? 0;
  // The note before may be a bar away.
  const from = tickAt(part, { bar: Math.max(0, place.bar - 1), tick: 0 });
  return edit(part, { from, to: at + ticks }, (notes) => {
    const earlier = notes.filter((note) => note.start < at);
    if (slot.notes.length === 0) {
      const end = Math.max(0, ...earlier.map((note) => note.end));
      const to = Math.min(at + ticks, nextStart(notes, at - 1, total));
      return notes.map((note) =>
        note.start < at && note.end === end ? { ...note, end: to } : note,
      );
    }
    const held = new Set<GridNote>();
    for (const note of notes.filter((other) => other.start === at)) {
      const before = earlier.findLast(
        (other) => voiceOf(other) === voiceOf(note),
      );
      if (before) {
        before.end = note.end;
        held.add(note);
      }
    }
    return notes.filter((note) => !held.has(note));
  });
}

export type Clip = {
  ticks: number;
  notation: PartNotation;
  strings: number[];
  capo: number;
  /** Starts are from the start of the clip. */
  notes: GridNote[];
};

export function copyNotes(part: EditPart, span: Span): Clip {
  return {
    ticks: span.to - span.from,
    notation: partNotation(part),
    strings: part.strings,
    capo: part.capo,
    notes: notesIn(part, span).map((note) => ({
      ...note,
      tie: false,
      start: note.start - span.from,
      end: Math.min(note.end, span.to) - span.from,
    })),
  };
}

/** Whether notes of the clip make sense in the part: drums only go to drums. */
export const canPaste = (clip: Clip, part: EditPart) =>
  (clip.notation === "drums") === (partNotation(part) === "drums");

/** Writes the clip over what is there. */
export function pasteNotes(part: EditPart, at: number, clip: Clip): EditPart {
  if (!canPaste(clip, part)) {
    return part;
  }
  const notes = clip.notes.flatMap((note) => {
    const converted = convert(note, clip, part);
    return converted
      ? [{ ...converted, start: note.start + at, end: note.end + at }]
      : [];
  });
  return edit(part, { from: at, to: at + clip.ticks }, (before) => [
    ...before
      .filter((note) => note.start < at || note.start >= at + clip.ticks)
      .map((note) =>
        note.start < at && note.end > at ? { ...note, end: at } : note,
      ),
    ...notes,
  ]);
}

function convert(note: GridNote, from: Clip, to: EditPart): GridNote | null {
  const notation = partNotation(to);
  if (notation === "drums") {
    return note;
  }
  if (
    notation === "frets" &&
    from.notation === "frets" &&
    from.strings.join() === to.strings.join()
  ) {
    return note;
  }
  const midi = soundOfNote(note, from);
  if (midi === null) {
    return null;
  }
  if (notation === "pitches") {
    return { ...note, string: 0, fret: 0, pitch: midi, effects: {} };
  }
  const voice = fretFor(to, midi);
  if (!voice) {
    return null;
  }
  const { pitch: _pitch, ...rest } = note;
  return { ...rest, ...voice };
}

/** MIDI of a note, `null` for a dead one. */
export function soundOfNote(
  note: Pick<GridNote, "string" | "fret" | "pitch">,
  part: { strings: readonly number[]; capo: number },
): number | null {
  if (note.pitch !== undefined) {
    return note.pitch;
  }
  const open = part.strings[part.strings.length - note.string];
  return note.fret === "x" || open === undefined
    ? null
    : open + note.fret + part.capo;
}

/** The lowest place on the neck for a pitch, an octave away when it has none. */
export function fretFor(
  part: { strings: readonly number[]; capo: number },
  midi: number,
): { string: number; fret: number } | null {
  for (const pitch of [midi, midi + 12, midi - 12, midi + 24, midi - 24]) {
    const places = part.strings.flatMap((open, i) => {
      const fret = pitch - open - part.capo;
      return fret >= 0 && fret <= MAX_FRET
        ? [{ string: part.strings.length - i, fret }]
        : [];
    });
    const [best] = places.sort((a, b) => a.fret - b.fret);
    if (best) {
      return best;
    }
  }
  return null;
}

/** Puts a hit on a drum, or takes it away. */
export function toggleHit(
  part: EditPart,
  place: Place,
  pitch: number,
  on?: boolean,
): EditPart {
  const at = tickAt(part, place);
  const has = notesIn(part, { from: at, to: at + 1 }).some(
    (note) => note.pitch === pitch,
  );
  if (on === has) {
    return part;
  }
  return edit(part, { from: at, to: at + 1 }, (notes) =>
    has
      ? notes.filter((note) => note.start !== at || note.pitch !== pitch)
      : [...notes, newNote({ pitch }, at, at + 1)],
  );
}

/** The bars of the span as whole bars, for copying them out. */
export function barSpan(part: EditPart, first: number, last = first): Span {
  const all = barStarts(part);
  return { from: all[first] ?? 0, to: all[last + 1] ?? all.at(-1) ?? 0 };
}

/** Other strings: every note keeps its pitch and takes the lowest place that sounds it. */
export function retune(part: EditPart, strings: number[]): EditPart {
  if (part.strings.length === 0 || strings.length === 0) {
    return { ...part, strings };
  }
  const padded = padBars(part, 1);
  return withBars(
    { ...padded, strings },
    padded.bars.map((bar) => {
      const ticks = barTicks(bar.time ?? part.time);
      const read = readBar(bar, ticks);
      if (read.notes.length === 0) {
        return bar;
      }
      return writeBar(
        {
          ...read,
          notes: read.notes.map((note) => {
            const midi = soundOfNote(note, part);
            const same =
              midi === null
                ? null
                : midi -
                  part.capo -
                  (strings[strings.length - note.string] ?? Infinity);
            // The hand stays where it is when the string still has the note.
            const place =
              midi === null
                ? { string: Math.min(note.string, strings.length) }
                : same !== null && same >= 0 && same <= MAX_FRET
                  ? { fret: same }
                  : fretFor({ strings, capo: part.capo }, midi);
            return { ...note, ...place };
          }),
        },
        bar,
      );
    }),
  );
}
