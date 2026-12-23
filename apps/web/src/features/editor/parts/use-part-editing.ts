"use client";

import { partNotation, type TabDuration } from "@chordtune/chord-sheet";
import { type PointerEvent, useRef, useState } from "react";

import type { NotePreview } from "../play/note-preview";
import { copiedNotes, keepNotes } from "./clipboard";
import {
  barStarts,
  canPaste,
  changeString,
  type Clip,
  copyNotes,
  type Effect,
  enterNote,
  moveNotes,
  notesAt,
  notesIn,
  pasteNotes,
  type Place,
  placeAt,
  removeNotes,
  setLength,
  slotAt,
  type Span,
  tickAt,
  tieBack,
  toggleEffect,
  toggleHit,
  transposeNotes,
} from "./edit";
import type { NoteDrag } from "./lane-row";
import { type GridNote, type Tool, toolOf, toolTicks, voiceOf } from "./notes";
import { type EditPart, ticksOf } from "./part";
import type { Cursor, Point } from "./part-grid";

/** Structure of the song, changed from a part: every part and the words follow. */
export type BarAction =
  "insert" | "insertBefore" | "duplicate" | "delete" | "split" | "merge";

export type PartCommand =
  | { type: "fret"; fret: number }
  | { type: "duration"; duration: TabDuration }
  | { type: "effect"; effect: Effect }
  | { type: "bars"; action: BarAction }
  | { type: "string"; by: 1 | -1 }
  | { type: "pitch"; by: number }
  | { type: "shift"; by: 1 | -1 }
  | { type: "move"; by: 1 | -1; extend?: boolean; bar?: boolean }
  | { type: "voice"; by: 1 | -1 }
  | { type: "hit"; voice?: number }
  | {
      type:
        | "dot"
        | "triplet"
        | "tie"
        | "delete"
        | "copy"
        | "cut"
        | "paste"
        | "again"
        | "select"
        | "selectBar"
        | "clear"
        | "longer"
        | "shorter";
    };

const DURATIONS: readonly TabDuration[] = [1, 2, 4, 8, 16, 32];
/** A second digit this soon makes one number: 1 and 2 are 12. */
const DIGIT_MS = 1000;
const MAX_FRET = 24;
/** How far «a little earlier or later» is. */
const SHIFT = 120;
const TRIPLET_SHIFT = 80;
/** The end of a note that makes it longer, in pixels. */
const GRIP = 9;

/** The same place, or the start of the last bar when its own bar is gone. */
export const inside = <T extends Place>(place: T, count: number): T =>
  place.bar < count
    ? place
    : { ...place, bar: Math.max(0, count - 1), tick: 0 };

export type PartEditing = ReturnType<typeof usePartEditing>;

/** The cursor at the beginning of a bar, on its first note. */
function startOf(part: EditPart, bar: number): Cursor {
  const notation = partNotation(part);
  const first = slotAt(part, { bar, tick: 0 }).notes.at(-1);
  return {
    bar,
    tick: 0,
    voice:
      notation === "frets"
        ? (first?.string ?? Math.min(3, part.strings.length))
        : (first?.pitch ?? (notation === "drums" ? 36 : middlePitch(part))),
  };
}

export function usePartEditing({
  part,
  count,
  start,
  preview,
  silent,
  onPart,
  onBars,
  onPlace,
  onRefuse,
}: {
  part: EditPart;
  count: number;
  /** The bar to open at. */
  start: number;
  preview: NotePreview;
  /** The song plays: single notes would only disturb. */
  silent: () => boolean;
  onPart: (part: EditPart, merge?: string) => void;
  onBars: (action: BarAction, first: number, last: number) => number | null;
  onPlace: (from: number, to: number | null) => void;
  onRefuse: () => void;
}) {
  const notation = partNotation(part);
  const [chosen, setCursorState] = useState(() => startOf(part, start));
  const [chosenAnchor, setAnchor] = useState<Place | null>(null);
  // An undo or an edit of the words may have taken the bar away from under the cursor.
  const cursor = inside(chosen, count);
  const anchor = chosenAnchor && inside(chosenAnchor, count);
  const [extending, setExtending] = useState(false);
  const [tool, setTool] = useState<Tool>({
    duration: notation === "drums" ? 16 : 8,
    dotted: false,
    triplet: false,
  });
  const [drag, setDrag] = useState<NoteDrag | null>(null);
  const press = useRef<{
    place: Place;
    voice: number;
    note: GridNote | null;
    grow: boolean;
    paint: boolean | null;
    x: number;
  } | null>(null);
  const digit = useRef<{ fret: number; at: number; place: string } | null>(
    null,
  );

  const ticks = toolTicks(tool);
  const barTicks = (bar: number) => ticksOf(part, part.bars[bar]);
  const voiceKey = notation === "frets" ? -cursor.voice : cursor.voice;

  const spanOf = (a: Place, b: Place): Span => {
    const ends = [a, b].map((place) => {
      const slot = slotAt(part, place);
      const own =
        slot.notes.length > 0
          ? slot
          : {
              start: place.tick,
              end: Math.min(slot.end, place.tick + ticks),
            };
      return {
        from: tickAt(part, { bar: place.bar, tick: own.start }),
        to: tickAt(part, { bar: place.bar, tick: own.end }),
      };
    });
    return {
      from: Math.min(...ends.map(({ from }) => from)),
      to: Math.max(...ends.map(({ to }) => to)),
    };
  };
  const selection = anchor ? spanOf(anchor, cursor) : null;

  /** What a command is about: the selection, else the note at the cursor, else its whole beat. */
  const scope = (next = part, at: Cursor = cursor) => {
    if (selection) {
      return {
        span: selection,
        match: undefined,
        notes: notesIn(next, selection),
      };
    }
    const sounding = notesAt(next, tickAt(next, at));
    const key = notation === "frets" ? -at.voice : at.voice;
    const own = sounding.find((note) => voiceOf(note) === key);
    if (own) {
      return {
        span: { from: own.start, to: own.start + 1 },
        match: (note: GridNote) => voiceOf(note) === key,
        notes: [own],
      };
    }
    // A piano roll points at one note; strings have a beat under the cursor.
    const beat = notation === "frets" ? sounding : [];
    const from = Math.min(...beat.map((note) => note.start));
    return {
      span: beat.length > 0 ? { from, to: from + 1 } : { from: 0, to: 0 },
      match: undefined,
      notes: beat,
    };
  };

  const setCursor = (next: Cursor, extend = false) => {
    if (extend) {
      setAnchor(anchor ?? { bar: cursor.bar, tick: cursor.tick });
    } else {
      setAnchor(null);
    }
    setCursorState(next);
    const slot = slotAt(part, next);
    // The tool follows the notes, so the next one written is as long as those around it.
    const under = slot.notes.length > 0 && toolOf(slot.end - slot.start);
    if (under && notation === "frets") {
      setTool(under);
    }
    if (extend) {
      const span = spanOf(anchor ?? cursor, next);
      onPlace(barPlace(span.from), barPlace(span.to));
    } else {
      onPlace(next.bar + next.tick / barTicks(next.bar), null);
    }
  };
  const barPlace = (tick: number) => {
    const total = barStarts(part).at(-1) ?? 0;
    if (tick >= total) {
      return part.bars.length;
    }
    const place = placeAt(part, tick);
    return place.bar + place.tick / barTicks(place.bar);
  };

  const hear = (
    notes: readonly Pick<GridNote, "string" | "fret" | "pitch">[],
  ) => {
    if (!silent()) {
      preview.play(part, notes);
    }
  };

  const step = (from: Cursor, by: 1 | -1): Cursor => {
    const slot = slotAt(part, from);
    const held = notation === "frets" && slot.notes.length > 0;
    if (by > 0) {
      const next = held
        ? slot.end
        : Math.min(
            notation === "frets" ? slot.end : Infinity,
            (Math.floor(from.tick / ticks) + 1) * ticks,
          );
      if (next < barTicks(from.bar)) {
        return { ...from, tick: next };
      }
      return from.bar + 1 < count
        ? { ...from, bar: from.bar + 1, tick: 0 }
        : from;
    }
    if (from.tick === 0) {
      if (from.bar === 0) {
        return from;
      }
      const bar = from.bar - 1;
      return step({ ...from, bar, tick: barTicks(bar) }, -1);
    }
    const before = slotAt(part, { bar: from.bar, tick: from.tick - 1 });
    return {
      ...from,
      tick:
        notation === "frets" && before.notes.length > 0
          ? before.start
          : Math.max(
              notation === "frets" ? before.start : 0,
              (Math.ceil(from.tick / ticks) - 1) * ticks,
            ),
    };
  };

  const setDuration = (next: Tool) => {
    setTool(next);
    const { span, match, notes } = scope();
    if (notes.length > 0 && notation !== "drums") {
      onPart(
        setLength(
          part,
          span,
          toolTicks(next),
          notation === "pitches" ? match : undefined,
        ),
      );
    }
  };

  const refuse = (next: EditPart | null) => {
    if (next) {
      onPart(next);
      return true;
    }
    onRefuse();
    return false;
  };

  const paste = (clip: Clip, at: number) => {
    if (!canPaste(clip, part)) {
      onRefuse();
      return;
    }
    onPart(pasteNotes(part, at, clip));
    const end = at + clip.ticks;
    const total = barStarts(part).at(-1) ?? 0;
    if (end < total) {
      setCursor({ ...placeAt(part, end), voice: cursor.voice });
    }
  };

  const act = (command: PartCommand) => {
    const { span, match, notes } = scope();
    switch (command.type) {
      case "fret": {
        if (notation !== "frets" || command.fret > MAX_FRET) {
          return;
        }
        const voice = { string: cursor.voice, fret: command.fret };
        onPart(enterNote(part, cursor, voice, ticks), "fret");
        setAnchor(null);
        hear([voice]);
        return;
      }
      case "hit": {
        const pitch = command.voice ?? cursor.voice;
        const has = notesAt(part, tickAt(part, cursor)).some(
          (note) => note.pitch === pitch && note.start === tickAt(part, cursor),
        );
        onPart(
          notation === "drums"
            ? toggleHit(part, cursor, pitch)
            : enterNote(part, cursor, { pitch }, ticks, true),
        );
        setCursorState({ ...cursor, voice: pitch });
        if (!has) {
          hear([{ string: 0, fret: 0, pitch }]);
        }
        return;
      }
      case "duration":
        setDuration({ ...tool, duration: command.duration });
        return;
      case "dot":
        setDuration({ ...tool, dotted: !tool.dotted, triplet: false });
        return;
      case "triplet":
        setDuration({ ...tool, triplet: !tool.triplet, dotted: false });
        return;
      case "longer":
      case "shorter": {
        const index =
          DURATIONS.indexOf(tool.duration) +
          (command.type === "longer" ? -1 : 1);
        const duration = DURATIONS[index];
        if (duration) {
          setDuration({ ...tool, duration });
        }
        return;
      }
      case "effect":
        if (notes.length > 0) {
          onPart(toggleEffect(part, span, command.effect, match));
        }
        return;
      case "tie":
        onPart(tieBack(part, cursor, ticks));
        return;
      case "delete":
        if (notes.length > 0) {
          onPart(removeNotes(part, span, match));
        }
        return;
      case "string": {
        if (
          notes.length > 0 &&
          refuse(changeString(part, span, command.by, match)) &&
          !selection
        ) {
          setCursorState({ ...cursor, voice: cursor.voice - command.by });
        }
        return;
      }
      case "pitch": {
        if (notes.length === 0) {
          return;
        }
        const next = transposeNotes(part, span, command.by, match);
        if (refuse(next) && next) {
          const at =
            notation === "pitches" && !selection
              ? { ...cursor, voice: cursor.voice + command.by }
              : cursor;
          setCursorState(at);
          hear(selection ? [] : scope(next, at).notes);
        }
        return;
      }
      case "shift": {
        const by = command.by * (tool.triplet ? TRIPLET_SHIFT : SHIFT);
        // On strings a chord is moved as a whole.
        const next = moveNotes(
          part,
          span,
          by,
          notation === "frets" ? undefined : match,
        );
        if (next === part) {
          return;
        }
        onPart(next);
        const from = placeAt(next, (notes[0]?.start ?? 0) + by);
        if (selection && anchor) {
          setAnchor(placeAt(next, tickAt(part, anchor) + by));
          setCursorState({
            ...placeAt(next, tickAt(part, cursor) + by),
            voice: cursor.voice,
          });
        } else {
          setCursorState({ ...from, voice: cursor.voice });
        }
        return;
      }
      case "move": {
        const next = command.bar
          ? {
              ...cursor,
              bar: Math.min(count - 1, Math.max(0, cursor.bar + command.by)),
              tick: 0,
            }
          : step(cursor, command.by);
        setCursor(next, command.extend);
        return;
      }
      case "voice": {
        if (notation === "pitches") {
          const up = -command.by;
          if (notes.length > 0) {
            act({ type: "pitch", by: up });
          } else {
            setCursorState({ ...cursor, voice: cursor.voice + up });
          }
          return;
        }
        const last = notation === "frets" ? part.strings.length : 0;
        const voice = cursor.voice + command.by;
        if (notation === "frets" && voice >= 1 && voice <= last) {
          setCursorState({ ...cursor, voice });
        }
        return;
      }
      case "copy":
      case "cut": {
        const own = selection ?? spanOf(cursor, cursor);
        keepNotes(copyNotes(part, own));
        if (command.type === "cut") {
          onPart(removeNotes(part, own));
        }
        return;
      }
      case "paste": {
        const clip = copiedNotes();
        if (clip) {
          paste(clip, selection?.from ?? tickAt(part, cursor));
        }
        return;
      }
      case "again": {
        const own = selection ?? barSpanOf(cursor.bar);
        paste(copyNotes(part, own), own.to);
        return;
      }
      case "select":
        setExtending(!extending);
        return;
      case "selectBar": {
        const own = barSpanOf(cursor.bar);
        setAnchor({ bar: cursor.bar, tick: 0 });
        const end = placeAt(part, own.to - 1);
        const slot = slotAt(part, end);
        const place = {
          bar: end.bar,
          tick:
            slot.notes.length > 0
              ? slot.start
              : Math.max(slot.start, own.to - own.from - ticks),
          voice: cursor.voice,
        };
        setCursorState(place);
        onPlace(cursor.bar, cursor.bar + 1);
        return;
      }
      case "clear":
        setAnchor(null);
        setExtending(false);
        return;
      case "bars": {
        const first = selection
          ? placeAt(part, selection.from).bar
          : cursor.bar;
        const last = selection
          ? placeAt(part, selection.to - 1).bar
          : cursor.bar;
        const next = onBars(command.action, first, last);
        if (next !== null) {
          setAnchor(null);
          setCursorState({ ...cursor, bar: Math.max(0, next), tick: 0 });
          onPlace(Math.max(0, next), null);
        }
      }
    }
  };
  const barSpanOf = (bar: number): Span => {
    const from = tickAt(part, { bar, tick: 0 });
    return { from, to: from + barTicks(bar) };
  };

  const typeDigit = (value: number, now: number) => {
    const place = `${cursor.bar}:${cursor.tick}:${cursor.voice}`;
    const before = digit.current;
    const joined =
      before && before.place === place && now - before.at < DIGIT_MS
        ? before.fret * 10 + value
        : value;
    const fret = joined <= MAX_FRET ? joined : value;
    digit.current = { fret, at: now, place };
    act({ type: "fret", fret });
  };

  // Pointer

  const snapped = (point: Point): Cursor => {
    const { bar, voice } = point;
    if (notation === "frets") {
      const slot = slotAt(part, point);
      return {
        bar,
        voice,
        tick:
          slot.notes.length > 0
            ? slot.start
            : Math.max(slot.start, Math.floor(point.tick / ticks) * ticks),
      };
    }
    return { bar, voice, tick: Math.floor(point.tick / ticks) * ticks };
  };

  const onPoint = (point: Point, event: PointerEvent<HTMLElement>) => {
    const next = snapped(point);
    const abs = tickAt(part, { bar: point.bar, tick: point.tick });
    if (event.shiftKey || extending) {
      setCursor(next, true);
      return;
    }
    press.current = {
      place: next,
      voice: next.voice,
      note: null,
      grow: false,
      paint: null,
      x: event.clientX,
    };
    if (notation === "drums") {
      const at = tickAt(part, next);
      const has = notesAt(part, at).some(
        (note) => note.pitch === next.voice && note.start === at,
      );
      press.current.paint = !has;
      setCursor(next);
      onPart(toggleHit(part, next, next.voice), "paint");
      if (!has) {
        hear([{ string: 0, fret: 0, pitch: next.voice }]);
      }
      return;
    }
    if (notation === "pitches") {
      const note = notesAt(part, abs).find(
        (other) => other.pitch === next.voice,
      );
      if (note) {
        const end =
          point.box.x +
          point.xInBar +
          ((note.end - abs) / point.box.ticks) * point.box.width;
        press.current.note = note;
        press.current.grow = end - (point.box.x + point.xInBar) < GRIP;
        setCursor({ ...placeAt(part, note.start), voice: next.voice });
        hear([note]);
      } else {
        setCursor(next);
        onPart(enterNote(part, next, { pitch: next.voice }, ticks, true));
        hear([{ string: 0, fret: 0, pitch: next.voice }]);
        press.current = null;
      }
      return;
    }
    setCursor(next);
    const own = notesAt(part, tickAt(part, next)).find(
      (note) => note.string === next.voice,
    );
    if (own) {
      hear([own]);
    }
  };

  const onDrag = (point: Point, event: PointerEvent<HTMLElement>) => {
    const began = press.current;
    if (!began) {
      return;
    }
    const next = snapped(point);
    if (notation === "drums") {
      if (
        began.paint !== null &&
        (next.tick !== cursor.tick || next.bar !== cursor.bar)
      ) {
        const at = { ...next, voice: began.voice };
        setCursorState(at);
        onPart(toggleHit(part, at, began.voice, began.paint), "paint");
      }
      return;
    }
    if (notation === "pitches") {
      const { note } = began;
      if (!note) {
        return;
      }
      const by = tickAt(part, next) - tickAt(part, began.place);
      const change = {
        start: note.start,
        voice: note.pitch ?? 0,
        by: began.grow ? 0 : by,
        up: began.grow ? 0 : next.voice - began.voice,
        grow: began.grow ? Math.max(by, ticks - (note.end - note.start)) : 0,
      };
      if (JSON.stringify(change) !== JSON.stringify(drag)) {
        setDrag(change);
      }
      return;
    }
    if (
      Math.abs(event.clientX - began.x) > 6 &&
      (next.bar !== cursor.bar || next.tick !== cursor.tick)
    ) {
      setAnchor(began.place);
      setCursorState({ ...next, voice: began.voice });
      const span = spanOf(began.place, next);
      onPlace(barPlace(span.from), barPlace(span.to));
    }
  };

  const onDrop = () => {
    const began = press.current;
    press.current = null;
    if (!drag || !began?.note) {
      setDrag(null);
      return;
    }
    setDrag(null);
    const { note } = began;
    const span = { from: note.start, to: note.start + 1 };
    const own = (other: GridNote) => other.pitch === note.pitch;
    if (drag.grow !== 0) {
      onPart(setLength(part, span, note.end - note.start + drag.grow, own));
      return;
    }
    const moved = moveNotes(part, span, drag.by, own);
    const at = note.start + (moved === part ? 0 : drag.by);
    const next =
      drag.up === 0
        ? moved
        : transposeNotes(moved, { from: at, to: at + 1 }, drag.up, own);
    if (next && next !== part) {
      const pitch = (note.pitch ?? 0) + drag.up;
      onPart(next);
      setCursorState({ ...placeAt(part, at), voice: pitch });
      if (drag.up !== 0) {
        hear([{ string: 0, fret: 0, pitch }]);
      }
    }
  };

  const under = scope();
  const own = selection ? null : under.notes[0];
  return {
    notation,
    cursor,
    /** Goes to a bar, unless the cursor is in it. */
    openBar: (bar: number) => {
      if (bar !== cursor.bar) {
        setCursor(startOf(part, bar));
      }
    },
    selection,
    extending,
    tool,
    ticks,
    drag,
    notes: under.notes,
    selectedNote:
      notation === "pitches" && own ? `${own.start}:${own.pitch}` : null,
    voiceKey,
    act,
    typeDigit,
    onPoint,
    onDrag,
    onDrop,
  };
}

function middlePitch(part: EditPart): number {
  for (const bar of part.bars) {
    for (const beat of bar.beats) {
      const pitch = beat.notes[0]?.pitch;
      if (pitch !== undefined) {
        return pitch;
      }
    }
  }
  return 60;
}
