"use client";

import {
  fromChordsOverLyrics,
  isChordLine,
  type Rhythm,
  type Section,
} from "@chordtune/chord-sheet";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  memo,
  type PointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import type { SongPlayer } from "@/features/player/engine";
import { TabView } from "@/features/song/tab-view";
import { TabStaff } from "@/features/tab/tab-staff";

import { chordChoices } from "../model/key-chords";
import { type Cell, isBlank, songMap } from "../model/song-map";
import {
  addSection,
  breakLine,
  cellRange,
  deleteBars,
  deleteLine,
  dragBarLine,
  duplicateBars,
  insertBar,
  insertSections,
  joinLines,
  mergeBar,
  moveBarLine,
  moveChord,
  putChord,
  readCell,
  removeMark,
  repeatOf,
  replaceChord,
  setRepeat,
  setWords,
  type Song,
  splitBar,
  splitSection,
} from "../model/structure";
import { isTyping } from "../parts/keys";
import {
  boxOf,
  chordPlace,
  type Letter,
  letterAt,
  nextStop,
  wordPlace,
} from "./pointing";
import { SectionHeader, type SongEdit } from "./section-menu";
import { type LineProps, SongLine, type Spot } from "./song-line";
import { type WordsCommand, WordsDock } from "./words-dock";

const DRAG_START = 5;
/** Letters of chords by the place on the keyboard: they work in a Russian layout too. */
const CHORD_KEY = /^Key([A-H])$/;

type Drag = {
  what:
    | { type: "chord"; cell: number; mark: number }
    | { type: "edge"; cell: number };
  x: number;
  y: number;
  moved: boolean;
  to: Letter | null;
};

export function WordsEditor({
  song,
  keyText,
  rhythms,
  start,
  compact,
  player,
  jump,
  onSong,
  onPlace,
  onRefuse,
  onVoicing,
  onEditTab,
}: {
  song: Song;
  keyText: string;
  rhythms: readonly Rhythm[];
  /** Bar of the song to open at. */
  start: number;
  compact: boolean;
  player: SongPlayer;
  /** Puts the cursor into a bar of the song. */
  jump: Ref<(bar: number) => void>;
  onSong: (song: Song, merge?: string) => void;
  onPlace: (from: number, to: number | null) => void;
  onRefuse: () => void;
  onVoicing: (chord: string) => void;
  onEditTab: (section: number, line: number) => void;
}) {
  const t = useTranslations("editor.song");
  const { doc } = song;
  const map = songMap(doc);
  const [picked, setPicked] = useState<Spot>(() => {
    const cell = map.cellAt[start] ?? 0;
    return spotAt(song, { cell, pos: 0 });
  });
  const [end, setEnd] = useState<number | null>(null);
  const [extending, setExtending] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const caret = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The click after a drag is not a tap. */
  const dragged = useRef(false);

  // Undo and other tabs change the song under the choice.
  const cell = Math.min(picked.cell, map.cells.length - 1);
  const own = readCell(song, cell);
  const known = picked.mark !== null && own.marks[picked.mark];
  const mark = known ? picked.mark : null;
  const pos = known ? known.pos : Math.min(picked.pos, own.text.length);
  const spot = useMemo<Spot>(() => ({ cell, pos, mark }), [cell, pos, mark]);
  const last = end === null ? cell : Math.min(end, map.cells.length - 1);
  const range = cellRange(cell, last);
  const first = range[0] ?? 0;
  const final = range.at(-1) ?? first;
  const chord = known && known.item.type === "chord" ? known.item.chord : null;
  const choices = useMemo(() => chordChoices(doc, keyText), [doc, keyText]);

  const place = (from: number, to: number | null, at = map) => {
    const a = at.cells[from]?.plays[0];
    const b = to === null ? undefined : at.cells[to]?.plays[0];
    if (a !== undefined) {
      onPlace(a, b === undefined || to === null ? null : b + 1);
    }
  };
  const pick = (next: Spot, of = song) => {
    setPicked(next);
    setEnd(null);
    setExtending(false);
    place(next.cell, null, songMap(of.doc));
  };
  useImperativeHandle(jump, () => (bar: number) => {
    const to = map.cellAt[bar];
    if (to !== undefined && to !== cell) {
      pick(spotAt(song, { cell: to, pos: 0 }));
    }
  });
  const extend = (to: number) => {
    setEnd(to);
    place(Math.min(cell, to), Math.max(cell, to));
  };

  /** Applies an edit and says whether anything came of it. */
  const apply = (next: Song, then?: Spot | null, merge?: string) => {
    if (next === song) {
      onRefuse();
      return;
    }
    onSong(next, merge);
    if (then) {
      pick(then, next);
    } else {
      setEnd(null);
      setExtending(false);
    }
  };
  const edit: SongEdit = (change, options) => {
    const next = change(song);
    if (next !== song) {
      onSong(next, options?.merge);
    }
  };

  const giveChord = (name: string) => {
    if (chord !== null && mark !== null) {
      apply(replaceChord(song, { cell, mark }, name), spot);
      return;
    }
    const next = putChord(song, cell, pos, name);
    apply(next, findChord(next, { cell, pos }, name));
  };

  const shiftChord = (by: 1 | -1) => {
    if (mark === null || !known) {
      return;
    }
    // By letters: the finest correction there is, over the bar line too.
    const inside = pos + by;
    const to: Letter | null =
      inside >= 0 && inside < Math.max(1, own.text.length)
        ? { cell, pos: inside }
        : map.cells[cell + by]
          ? {
              cell: cell + by,
              pos:
                by > 0
                  ? 0
                  : Math.max(0, readCell(song, cell - 1).text.length - 1),
            }
          : null;
    if (to) {
      const next = moveChord(song, { cell, mark }, to);
      apply(
        next,
        chord === null ? spotAt(next, to) : findChord(next, to, chord),
        "shift",
      );
    }
  };

  const command = (name: WordsCommand) => {
    switch (name) {
      case "earlier":
        shiftChord(-1);
        return;
      case "later":
        shiftChord(1);
        return;
      case "remove":
        if (mark !== null) {
          apply(removeMark(song, { cell, mark }), { cell, pos, mark: null });
        }
        return;
      case "voicing":
        if (chord) {
          onVoicing(chord);
        }
        return;
      case "words":
        setEditing(cell);
        return;
      case "insert": {
        const next = insertBar(song, final, "after");
        apply(next, spotAt(next, { cell: final + 1, pos: 0 }));
        return;
      }
      case "duplicate": {
        const next = duplicateBars(song, range);
        apply(next, spotAt(next, { cell: final + 1, pos: 0 }));
        return;
      }
      case "delete": {
        const next = deleteBars(song, range);
        apply(next, spotAt(next, { cell: first, pos: 0 }));
        return;
      }
      case "select":
        setExtending(true);
        return;
      case "split": {
        // At a chord inside of the bar, else at the chosen word, else in its middle.
        const middle =
          pos > 0
            ? pos
            : (own.marks.find(
                (other) => other.item.type === "chord" && other.pos > 0,
              )?.pos ?? wordPlace(own.text, own.text.length / 2));
        const next = splitBar(song, cell, middle);
        apply(next, spotAt(next, { cell: cell + 1, pos: 0 }));
        return;
      }
      case "merge":
        apply(mergeBar(song, cell), { cell, pos: 0, mark: null });
        return;
      case "break":
        apply(breakLine(song, cell), spot);
        return;
      case "join":
        apply(joinLines(song, cell), spot);
        return;
      case "section":
        apply(splitSection(song, cell, t("newSection")), spot);
        return;
      case "barEarlier":
      case "barLater":
        apply(
          moveBarLine(song, cell, name === "barLater" ? 1 : -1),
          spotAt(song, { cell, pos: 0 }),
        );
        return;
      case "repeatMore":
      case "repeatLess": {
        const times = repeatOf(song, cell) + (name === "repeatMore" ? 1 : -1);
        onSong(setRepeat(song, cell, times), "repeat");
      }
    }
  };

  const step = (by: 1 | -1) => {
    // Chords and syllables one after another.
    const places = [
      ...own.marks.map((other) => other.pos),
      nextStop(own.text, pos, by) ?? -1,
    ].filter((at) => at >= 0 && (by > 0 ? at > pos : at < pos));
    if (places.length > 0) {
      const at = by > 0 ? Math.min(...places) : Math.max(...places);
      pick(spotAt(song, { cell, pos: at }));
      return;
    }
    const next = map.cells[cell + by];
    if (next) {
      const { text } = readCell(song, next.id);
      pick(
        spotAt(song, {
          cell: next.id,
          pos: by > 0 ? 0 : (nextStop(text, text.length, -1) ?? 0),
        }),
      );
    }
  };
  const lineStep = (by: 1 | -1) => {
    const now = map.cells[cell];
    const at = map.cells.filter(
      (other) => other.section === now?.section && other.line === now.line,
    );
    const edge = (by > 0 ? at.at(-1) : at[0])?.id ?? cell;
    const near = map.cells[edge + by];
    if (!near) {
      return;
    }
    const row = map.lines[near.section]?.[near.line] ?? [];
    const target =
      row[
        Math.min(
          at.findIndex(({ id }) => id === cell),
          row.length - 1,
        )
      ];
    if (target) {
      pick(spotAt(song, { cell: target.id, pos: 0 }));
    }
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isTyping(event.target)) {
      return;
    }
    const { key, code, shiftKey: shift, altKey: alt } = event;
    const ctrl = event.ctrlKey || event.metaKey;
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    if (ctrl) {
      if (code === "KeyD") {
        run(() => command("duplicate"));
      } else if (key === "ArrowLeft" || key === "ArrowRight") {
        const to = map.cells[cell + (key === "ArrowLeft" ? -1 : 1)];
        run(() => to && pick(spotAt(song, { cell: to.id, pos: 0 })));
      }
      return;
    }
    switch (key) {
      case "ArrowLeft":
      case "ArrowRight": {
        const by = key === "ArrowLeft" ? -1 : 1;
        run(() => {
          if (alt) {
            shiftChord(by);
          } else if (shift) {
            extend(Math.min(map.cells.length - 1, Math.max(0, last + by)));
          } else {
            step(by);
          }
        });
        return;
      }
      case "ArrowUp":
      case "ArrowDown":
        run(() => lineStep(key === "ArrowUp" ? -1 : 1));
        return;
      case "Delete":
      case "Backspace":
        run(() => command(shift || end !== null ? "delete" : "remove"));
        return;
      case "Insert":
        run(() => command("insert"));
        return;
      case "Enter":
        run(() => command("words"));
        return;
      case "Escape":
        run(() => pick(spot));
        return;
      case "[":
      case "]": {
        run(() => command(key === "[" ? "barEarlier" : "barLater"));
        return;
      }
    }
    if (alt) {
      return;
    }
    if (/^[1-9]$/.test(key)) {
      const name = [...choices.used, ...choices.fitting][Number(key) - 1];
      if (name) {
        run(() => giveChord(name));
      }
      return;
    }
    const letter = CHORD_KEY.exec(code)?.[1];
    if (letter && input.current) {
      const field = input.current;
      run(() => {
        field.focus();
        field.value = letter;
      });
    }
  };

  const onPaste = (event: ClipboardEvent) => {
    if (event.defaultPrevented || isTyping(event.target)) {
      return;
    }
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!text.trim()) {
      return;
    }
    event.preventDefault();
    const pasted = text.trim();
    if (!pasted.includes("\n") && isChordLine(pasted) && !/\s/.test(pasted)) {
      giveChord(pasted);
      return;
    }
    const { sections } = fromChordsOverLyrics(text).doc;
    const at = map.cells[cell]?.section ?? doc.sections.length - 1;
    const next = insertSections(song, at, sections);
    const added = songMap(next.doc).cells.find(
      (other) => other.section === at + 1,
    );
    apply(next, added ? spotAt(next, { cell: added.id, pos: 0 }) : null);
  };

  const latest = useRef({ onKey, onPaste });
  useEffect(() => {
    latest.current = { onKey, onPaste };
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => latest.current.onKey(event);
    const paste = (event: ClipboardEvent) => latest.current.onPaste(event);
    window.addEventListener("keydown", key);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("paste", paste);
    };
  }, []);

  // The chosen bar stays in sight, and so does the one that sounds.
  useEffect(() => {
    root.current
      ?.querySelector(`[data-cell="${cell}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cell]);
  useEffect(() => {
    let shown: Element | null = null;
    const stop = player.onFrame((at) => {
      const id = player.getState().playing
        ? map.cellAt[Math.floor(at + 1e-6)]
        : undefined;
      const next =
        id === undefined
          ? null
          : (root.current?.querySelector(`[data-cell="${id}"]`) ?? null);
      if (next !== shown) {
        shown?.removeAttribute("data-playing");
        next?.setAttribute("data-playing", "");
        next?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        shown = next;
      }
    });
    const pause = player.subscribe(() => {
      if (!player.getState().playing) {
        shown?.removeAttribute("data-playing");
        shown = null;
      }
    });
    return () => {
      stop();
      pause();
      shown?.removeAttribute("data-playing");
    };
  }, [player, map]);

  // Pointer

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    dragged.current = false;
    if (event.button !== 0 || !(event.target instanceof Element)) {
      return;
    }
    const sign = event.target.closest<HTMLElement>("[data-mark]");
    const edge = event.target.closest<HTMLElement>("[data-edge]");
    const box = sign?.closest<HTMLElement>("[data-cell]");
    if (!edge && !box) {
      return;
    }
    drag.current = {
      what:
        sign && box
          ? {
              type: "chord",
              cell: Number(box.dataset.cell),
              mark: Number(sign.dataset.mark),
            }
          : { type: "edge", cell: Number(edge?.dataset.edge) },
      x: event.clientX,
      y: event.clientY,
      moved: false,
      to: null,
    };
  };

  const target = (began: Drag, x: number, y: number): Letter | null => {
    const letter = letterAt(x, y);
    if (!letter) {
      return null;
    }
    const { text } = readCell(song, letter.cell);
    if (began.what.type === "chord") {
      return chordPlace(text, letter);
    }
    return letter.cell === began.what.cell ||
      letter.cell === began.what.cell - 1
      ? { cell: letter.cell, pos: wordPlace(text, letter.pos) }
      : null;
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const began = drag.current;
    const sheet = root.current;
    const line = caret.current;
    if (!began || !sheet || !line) {
      return;
    }
    if (
      !began.moved &&
      Math.hypot(event.clientX - began.x, event.clientY - began.y) < DRAG_START
    ) {
      return;
    }
    if (!began.moved) {
      began.moved = true;
      // Not before: the click of a captured pointer goes to the sheet instead of the chord.
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    // A finger covers the letter: what it points at is a little higher.
    const lift = event.pointerType === "touch" ? 22 : 0;
    began.to = target(began, event.clientX, event.clientY - lift);
    const box = began.to && boxOf(sheet, began.to);
    const own = sheet.getBoundingClientRect();
    line.style.opacity = box ? "1" : "0";
    if (box) {
      line.style.transform = `translate(${box.left - own.left}px, ${box.top - own.top}px)`;
      line.style.height = `${box.height}px`;
      line.textContent =
        began.what.type === "chord"
          ? signName(song, began.what.cell, began.what.mark)
          : "";
    }
  };

  const onPointerUp = () => {
    const began = drag.current;
    drag.current = null;
    if (caret.current) {
      caret.current.style.opacity = "0";
    }
    if (!began?.moved) {
      return;
    }
    dragged.current = true;
    const { what, to } = began;
    if (!to) {
      return;
    }
    if (what.type === "edge") {
      const next = dragBarLine(song, what.cell, to);
      if (next !== song) {
        apply(next, spotAt(next, { cell: what.cell, pos: 0 }));
      }
      return;
    }
    const moving = readCell(song, what.cell).marks[what.mark];
    if (!moving || (to.cell === what.cell && to.pos === moving.pos)) {
      return;
    }
    const next = moveChord(song, what, to);
    apply(
      next,
      moving.item.type === "chord"
        ? findChord(next, to, moving.item.chord)
        : spotAt(next, to),
    );
  };

  const onClick = (event: React.MouseEvent<HTMLElement>) => {
    if (dragged.current || !(event.target instanceof Element)) {
      dragged.current = false;
      return;
    }
    if (event.target.closest("button, input, a")) {
      return;
    }
    const letter = letterAt(event.clientX, event.clientY);
    if (!letter) {
      return;
    }
    if (event.shiftKey || extending) {
      extend(letter.cell);
      setExtending(false);
      return;
    }
    const sign = event.target.closest<HTMLElement>("[data-mark]");
    const { text, marks } = readCell(song, letter.cell);
    if (sign) {
      const index = Number(sign.dataset.mark);
      pick({ cell: letter.cell, pos: marks[index]?.pos ?? 0, mark: index });
      return;
    }
    pick({ ...chordPlace(text, letter), mark: null });
  };

  const onWords = (id: number, text: string, then: "stay" | "next") => {
    const next = setWords(song, id, text);
    if (next !== song) {
      onSong(next);
    }
    const following = then === "next" ? songMap(next.doc).cells[id + 1] : null;
    setEditing(following?.id ?? null);
    if (following) {
      pick({ cell: following.id, pos: 0, mark: null }, next);
    }
  };
  // Lines are drawn again only when they change, so what they call must not.
  const words = useRef(onWords);
  useEffect(() => {
    words.current = onWords;
  });
  const [lineCalls] = useState<Pick<LineProps, "onWords" | "onCancel">>(() => ({
    onWords: (...args) => words.current(...args),
    onCancel: () => setEditing(null),
  }));

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:pr-[var(--video-side,0)]">
        {/* Keys are read for the whole editor. */}
        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events */}
        <div
          ref={root}
          data-testid="words"
          className="relative mx-auto flex max-w-4xl flex-col gap-5 px-4 pt-2 pb-10 md:px-8"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            drag.current = null;
            if (caret.current) {
              caret.current.style.opacity = "0";
            }
          }}
          onClick={onClick}
          onDoubleClick={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest("[data-words]")
            ) {
              setEditing(cell);
            }
          }}
        >
          {doc.sections.map((section, s) => (
            <section
              // Sections have no names of their own to tell them apart.
              // oxlint-disable-next-line react/no-array-index-key
              key={s}
              className="flex flex-col [contain-intrinsic-size:auto_300px] [content-visibility:auto]"
            >
              {(section.label !== null || s > 0 || doc.sections.length > 1) && (
                <SectionHeader
                  section={section}
                  index={s}
                  count={doc.sections.length}
                  rhythms={rhythms}
                  onEdit={edit}
                />
              )}
              <SectionLines
                section={section}
                index={s}
                lines={map.lines[s] ?? []}
                spot={map.cells[cell]?.section === s ? spot : null}
                from={end === null ? null : first}
                to={end === null ? null : final}
                editing={editing}
                calls={lineCalls}
                onEditTab={onEditTab}
                onDeleteLine={(line) => apply(deleteLine(song, s, line))}
              />
            </section>
          ))}
          <Button
            variant="ghost"
            className="-ml-2 h-11 self-start text-muted-foreground"
            onClick={() => {
              const next = addSection(song, t("newSection"));
              const added = songMap(next.doc).cells.find(
                (other) => other.section === next.doc.sections.length - 1,
              );
              apply(
                next,
                added ? spotAt(next, { cell: added.id, pos: 0 }) : null,
              );
            }}
          >
            <Plus />
            {t("addSection")}
          </Button>
          <div
            ref={caret}
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 border-chord border-l-2 pl-0.5 font-semibold text-chord text-sm opacity-0"
          />
        </div>
      </div>
      <div className="border-border border-t bg-surface px-3 pt-2 md:px-8">
        {extending ? (
          <p className="flex h-11 items-center justify-between gap-3 text-sm md:h-9">
            {t("selectHint")}
            <Button variant="ghost" onClick={() => setExtending(false)}>
              {t("cancel")}
            </Button>
          </p>
        ) : (
          <WordsDock
            used={choices.used}
            fitting={choices.fitting}
            current={chord}
            chosen={chord ? "chord" : mark === null ? null : "sign"}
            repeat={repeatOf(song, cell)}
            compact={compact}
            inputRef={input}
            onChord={giveChord}
            onCommand={command}
          />
        )}
      </div>
    </>
  );
}

const SectionLines = memo(function SectionLines({
  section,
  index,
  lines,
  spot,
  from,
  to,
  editing,
  calls,
  onEditTab,
  onDeleteLine,
}: {
  section: Section;
  index: number;
  lines: readonly (readonly Cell[])[];
  spot: Spot | null;
  from: number | null;
  to: number | null;
  editing: number | null;
  calls: Pick<LineProps, "onWords" | "onCancel">;
  onEditTab: (section: number, line: number) => void;
  onDeleteLine: (line: number) => void;
}) {
  const t = useTranslations("editor.song");
  return section.lines.map((line, l) => {
    // oxlint-disable-next-line react/no-array-index-key
    const key = `${index}:${l}`;
    const cells = lines[l] ?? [];
    if (line.type === "line") {
      const has = (id: number | null | undefined) =>
        id !== null && id !== undefined && cells.some((cell) => cell.id === id);
      const inRange =
        from !== null &&
        to !== null &&
        cells.some(({ id }) => id >= from && id <= to);
      return isBlank(line.items) ? (
        <div key={key} className="h-4" />
      ) : (
        <SongLine
          key={key}
          line={line}
          cells={cells}
          spot={has(spot?.cell) ? spot : null}
          from={inRange ? from : null}
          to={inRange ? to : null}
          editing={has(editing) ? editing : null}
          {...calls}
        />
      );
    }
    return (
      <div key={key} className="group relative my-1">
        {line.type === "tab" ? (
          <TabView lines={line.lines} />
        ) : (
          <TabStaff block={line.block} />
        )}
        <div className="mt-1 flex gap-1">
          {line.type === "alphatex" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEditTab(index, l)}
            >
              <Pencil />
              {t("editTab")}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => onDeleteLine(l)}>
            <Trash2 />
            {t("deleteTab")}
          </Button>
        </div>
      </div>
    );
  });
});

/** The place, with the chord that stands there taken along. */
function spotAt(song: Song, { cell, pos }: Letter): Spot {
  const mark = readCell(song, cell).marks.findIndex(
    (other) => other.pos === pos && other.item.type === "chord",
  );
  return { cell, pos, mark: mark >= 0 ? mark : null };
}

/** Where a chord went: next to where it was put, if its bar became two. */
function findChord(song: Song, at: Letter, chord: string): Spot {
  for (const { cell, pos } of [
    at,
    { cell: at.cell + 1, pos: 0 },
    { cell: at.cell - 1, pos: 0 },
    { cell: at.cell - 1, pos: at.pos },
  ]) {
    const { marks } = readCell(song, cell);
    const mark = marks.findIndex(
      ({ item, pos: other }) =>
        other === pos && item.type === "chord" && item.chord === chord,
    );
    if (mark >= 0) {
      return { cell, pos, mark };
    }
  }
  return spotAt(song, at);
}

function signName(song: Song, cell: number, mark: number): string {
  const item = readCell(song, cell).marks[mark]?.item;
  return item?.type === "chord" ? item.chord : "";
}
