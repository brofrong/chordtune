"use client";

import {
  type Item,
  type Line,
  type Mark,
  splitLine,
} from "@chordtune/chord-sheet";
import { memo, useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import type { Cell } from "../model/song-map";

/** What is chosen in the song: a place for a chord or a sign that is already there. */
export type Spot = { cell: number; pos: number; mark: number | null };

export type LineProps = {
  line: Line & { type: "line" };
  cells: readonly Cell[];
  spot: Spot | null;
  /** First and last chosen bars, when there are several. */
  from: number | null;
  to: number | null;
  /** The bar whose words are being typed. */
  editing: number | null;
  onWords: (cell: number, text: string, then: "stay" | "next") => void;
  onCancel: () => void;
};

/** One line of the song, bar by bar. Its own taps are read by the editor around it. */
export const SongLine = memo(
  function SongLine(props: LineProps) {
    const { line, cells, spot, from, to, editing } = props;
    return (
      <div className="flex flex-wrap gap-y-1">
        {cells.map((cell, i) => (
          <Bar
            key={cell.id}
            cell={cell}
            items={line.items.slice(cell.from, cell.to)}
            first={i === 0}
            spot={spot?.cell === cell.id ? spot : null}
            chosen={
              from !== null && to !== null && cell.id >= from && cell.id <= to
            }
            editing={editing === cell.id}
            onWords={props.onWords}
            onCancel={props.onCancel}
          />
        ))}
      </div>
    );
  },
  (a, b) =>
    a.line === b.line &&
    a.spot === b.spot &&
    a.from === b.from &&
    a.to === b.to &&
    a.editing === b.editing &&
    a.cells.length === b.cells.length &&
    a.cells.every((cell, i) => {
      const other = b.cells[i];
      return cell.id === other?.id && cell.plays[0] === other.plays[0];
    }),
);

type Piece = {
  pos: number;
  text: string;
  marks: { mark: Mark; index: number }[];
};

/** Words in pieces that may wrap: every word and every sign starts one. */
function piecesOf(text: string, marks: readonly Mark[], also: number | null) {
  const cuts = new Set([0, ...marks.map(({ pos }) => pos)]);
  for (const { index } of text.matchAll(/\S+/g)) {
    cuts.add(index);
  }
  if (also !== null) {
    cuts.add(Math.min(also, text.length));
  }
  const sorted = [...cuts].sort((a, b) => a - b);
  return sorted.map((pos, i): Piece => ({
    pos,
    text: text.slice(pos, sorted[i + 1]),
    marks: marks.flatMap((mark, index) =>
      mark.pos === pos ? [{ mark, index }] : [],
    ),
  }));
}

const signOf = (item: Exclude<Item, { type: "text" }>) =>
  item.type === "chord"
    ? item.chord
    : item.type === "repeat"
      ? `×${item.times}`
      : item.type === "rhythm"
        ? `@${item.key}`
        : "";

function Bar({
  cell,
  items,
  first,
  spot,
  chosen,
  editing,
  onWords,
  onCancel,
}: {
  cell: Cell;
  items: readonly Item[];
  first: boolean;
  spot: Spot | null;
  chosen: boolean;
  editing: boolean;
} & Pick<LineProps, "onWords" | "onCancel">) {
  const { text, marks } = splitLine(items);
  const bar = cell.plays[0];
  const plays = bar !== undefined;
  if (!plays && marks.length === 0 && !text.trim() && !editing) {
    return <div className="h-4" />;
  }
  const point = spot && spot.mark === null ? spot.pos : null;
  return (
    <div
      data-cell={cell.id}
      className={cn(
        "relative flex max-w-full cursor-pointer flex-wrap rounded-md pt-1 pr-2 transition-colors data-playing:bg-primary/15",
        plays && "min-w-18 pl-2.5",
        (spot || chosen) && "bg-foreground/6",
      )}
    >
      {plays && (
        <span
          data-edge={first ? undefined : cell.id}
          aria-hidden
          className={cn(
            "absolute inset-y-1 -left-2 w-4 touch-none",
            !first && "cursor-col-resize",
          )}
        >
          <span className="absolute inset-y-0 left-2 w-px bg-muted-foreground/45" />
        </span>
      )}
      {first && plays && (
        <span className="absolute top-0 left-1 text-[9px] text-muted-foreground/70 leading-none tabular-nums">
          {bar + 1}
        </span>
      )}
      {editing ? (
        <WordsInput
          chords={marks
            .filter(({ item }) => item.type === "chord")
            .map(({ item }) => signOf(item))
            .join("  ")}
          text={text}
          onDone={(next, then) => onWords(cell.id, next, then)}
          onCancel={onCancel}
        />
      ) : (
        piecesOf(text, marks, point).map((piece) => (
          <span
            key={piece.pos}
            data-pos={piece.pos}
            className="relative inline-flex flex-col"
          >
            <span className="flex h-7 items-end gap-1 pr-1">
              {piece.marks.map(({ mark, index }) => (
                <span
                  key={index}
                  data-mark={index}
                  data-testid="chord"
                  className={cn(
                    "relative -mx-0.5 cursor-grab touch-none select-none rounded-md px-0.5 font-semibold text-[15px] leading-6 before:absolute before:-inset-x-1.5 before:-inset-y-1",
                    mark.item.type === "chord"
                      ? "text-chord"
                      : "text-muted-foreground text-xs",
                    spot?.mark === index &&
                      "bg-primary text-primary-foreground",
                  )}
                >
                  {signOf(mark.item)}
                </span>
              ))}
              {point === piece.pos && (
                <span
                  data-testid="spot"
                  className="pointer-events-none absolute top-1.5 left-0 flex h-5 min-w-5 items-center justify-center rounded-md border border-chord border-dashed text-chord text-sm leading-none"
                >
                  +
                </span>
              )}
            </span>
            <span
              data-words
              className="min-h-6 whitespace-pre text-[17px] leading-6"
            >
              {piece.text}
            </span>
          </span>
        ))
      )}
    </div>
  );
}

function WordsInput({
  chords,
  text,
  onDone,
  onCancel,
}: {
  chords: string;
  text: string;
  onDone: (text: string, then: "stay" | "next") => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const finish = (then: "stay" | "next") => {
    if (!done.current) {
      done.current = true;
      onDone(input.current?.value ?? text, then);
    }
  };
  return (
    <span className="flex flex-col">
      <span className="flex h-7 items-end whitespace-pre font-semibold text-[15px] text-chord leading-6">
        {chords}
      </span>
      <input
        ref={input}
        defaultValue={text.trimEnd()}
        data-testid="words-input"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        onBlur={() => finish("stay")}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            finish("stay");
          } else if (event.key === "Tab" && !event.shiftKey) {
            event.preventDefault();
            finish("next");
          } else if (event.key === "Escape") {
            event.preventDefault();
            done.current = true;
            onCancel();
          }
          event.stopPropagation();
        }}
        className="field-sizing-content min-w-16 max-w-full rounded-md bg-surface-2 text-[17px] leading-6 outline-none ring-2 ring-ring"
      />
    </span>
  );
}
