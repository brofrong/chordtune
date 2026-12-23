"use client";

import { chordKey } from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";
import { memo } from "react";

import { TabView } from "@/features/song/tab-view";
import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";
import { barInk, type Ink, type Score } from "./ink";
import { SectionName } from "./section-name";
import {
  type Block,
  type Cell,
  gluedGroups,
  type Piece,
  type Row,
  type Sheet,
} from "./sheet";
import { Staff, staffWidth } from "./staff";

/** Letters are about this wide against the size of the text. */
const LETTER = 0.5;
const CHORD_LETTER = 0.6;

/** Room a chord needs past its words, or the next chord would run into it. */
function overhang({ chord, text }: Piece): string | undefined {
  if (!chord) {
    return undefined;
  }
  const missing =
    chord.length * CHORD_LETTER + 0.45 - text.trimEnd().length * LETTER;
  return missing > 0 ? `${missing.toFixed(2)}em` : undefined;
}

/**
 * The whole song on the page. Bars carry `data-cell`: the pointer finds them by it, outside
 * React, so nothing here renders while the song plays.
 */
export const SheetView = memo(function SheetView({
  player,
  sheet,
  score,
  tabs,
  covered,
  manyRhythms,
}: {
  player: SongPlayer;
  sheet: Sheet;
  /** What is drawn under the words. */
  score: Score | null;
  tabs: boolean;
  /** A chosen part stands in for the author's own tabs. */
  covered: boolean;
  /** With several rhythms a section says which one it takes. */
  manyRhythms: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-[2.1em] text-[calc(1.0625rem*var(--text-scale,1))] [--staff-line:color-mix(in_oklab,var(--muted-foreground)_38%,transparent)] md:text-[calc(1.1875rem*var(--text-scale,1))]",
      )}
    >
      {sheet.blocks.map((block) => (
        <SectionView
          key={block.section}
          player={player}
          block={block}
          score={tabs ? score : null}
          tabs={tabs}
          covered={covered}
          manyRhythms={manyRhythms}
        />
      ))}
    </div>
  );
});

function SectionView({
  player,
  block,
  score,
  tabs,
  covered,
  manyRhythms,
}: {
  player: SongPlayer;
  block: Block;
  score: Score | null;
  tabs: boolean;
  covered: boolean;
  manyRhythms: boolean;
}) {
  const t = useTranslations("song");
  return (
    <section data-section={block.section} className="flex flex-col">
      {block.label !== null && (
        <h2
          className={cn(
            "mb-[0.7em] flex items-baseline gap-[0.8em] font-medium text-[0.8em] text-muted-foreground tracking-[-0.01em]",
            !tabs && block.rows[0]?.kind === "bars" && "mb-[1.1em]",
          )}
        >
          <SectionName player={player} block={block} />
          {manyRhythms && block.rhythm && (
            <span className="font-semibold">{block.rhythm}</span>
          )}
          {block.tempo && (
            <span className="shrink-0 tabular-nums">
              {t("bpm", { bpm: block.tempo })}
            </span>
          )}
        </h2>
      )}
      <div
        className={cn("flex flex-col", tabs ? "gap-[0.9em]" : "gap-[0.35em]")}
      >
        {tabs
          ? streams(block.rows, score !== null).map((stream, index) =>
              "cells" in stream ? (
                // Index as key: lines are positional
                <Stream
                  key={index}
                  cells={stream.cells}
                  score={covered || !stream.own ? score : null}
                />
              ) : (
                <RowView key={index} row={stream.row} />
              ),
            )
          : joined(block.rows).map((row, index) => (
              // Index as key: lines are positional
              <RowView key={index} row={row} />
            ))}
      </div>
    </section>
  );
}

/** Lines of bars without words make one grid, however they were broken in the text. */
function joined(rows: readonly Row[]): Row[] {
  const result: Row[] = [];
  for (const row of rows) {
    const last = result.at(-1);
    if (row.kind === "chords" && last?.kind === "chords") {
      result[result.length - 1] = {
        kind: "chords",
        cells: [...last.cells, ...row.cells],
      };
    } else {
      result.push(row);
    }
  }
  return result;
}

/** A bar and the words sung in it before the next line begins. */
type StreamCell = { cell: Cell; tail: Piece[] };

/**
 * With a tab the song reads like a score: bars of a section go one after another and break only
 * at the edge of the page. Words before the first chord of a line are sung over the bar before.
 */
function streams(
  rows: readonly Row[],
  scored: boolean,
): ({ cells: StreamCell[]; own: boolean } | { row: Row })[] {
  const result: ({ cells: StreamCell[]; own: boolean } | { row: Row })[] = [];
  for (const row of rows) {
    if (
      row.kind === "ascii" ||
      row.kind === "words" ||
      (row.kind !== "tab" && !scored)
    ) {
      result.push({ row });
      continue;
    }
    const own = row.kind === "tab";
    let last = result.at(-1);
    if (!last || !("cells" in last) || last.own !== own) {
      last = { cells: [], own };
      result.push(last);
    }
    for (const cell of row.cells) {
      const before = last.cells.at(-1);
      if (cell.spans.length === 0 && before) {
        before.tail.push(...cell.pieces);
      } else {
        last.cells.push({ cell, tail: [] });
      }
    }
  }
  return result;
}

const isSilent = (ink: Ink | null) =>
  ink !== null &&
  ink.frets.length +
    ink.drums.length +
    ink.pitches.length +
    ink.strokes.length ===
    0;

/** Silent bars in a row that are worth a line of their own; words make bars wide. */
const LONG_REST = 4;
const LONG_SUNG_REST = 2;

type InkedCell = StreamCell & { ink: Ink | null; repeats: boolean };

const hasWords = (cells: readonly StreamCell[]) =>
  cells.some(
    ({ cell, tail }) =>
      tail.length > 0 || cell.pieces.some(({ text }) => text.trim()),
  );

function Stream({
  cells,
  score,
}: {
  cells: StreamCell[];
  score: Score | null;
}) {
  // Every bar keeps its line: a long rest is a thin one, a short rest stays on the staff.
  const runs: { silent: boolean; cells: InkedCell[] }[] = [];
  let chord: string | null = null;
  for (const { cell, tail } of cells) {
    const ink = inkOf(cell, score);
    const silent = score !== null && isSilent(ink);
    const names = cell.pieces.flatMap((piece) => piece.chord ?? []);
    const inked = {
      cell,
      tail,
      ink,
      repeats: names.length === 1 && names[0] === chord,
    };
    chord = names.at(-1) ?? chord;
    const last = runs.at(-1);
    if (last?.silent === silent) {
      last.cells.push(inked);
    } else {
      runs.push({ silent, cells: [inked] });
    }
  }
  const joinedRuns: typeof runs = [];
  for (const run of runs) {
    const last = joinedRuns.at(-1);
    const short =
      run.silent &&
      runs.length > 1 &&
      run.cells.length < (hasWords(run.cells) ? LONG_SUNG_REST : LONG_REST);
    if (last && !last.silent && (short || !run.silent)) {
      last.cells.push(...run.cells);
    } else {
      joinedRuns.push({ silent: run.silent && !short, cells: [...run.cells] });
    }
  }
  return joinedRuns.map((run, index) => (
    // Index as key: runs are positional
    <Run key={index} cells={run.cells} score={score} silent={run.silent} />
  ));
}

function Run({
  cells,
  score,
  silent,
}: {
  cells: InkedCell[];
  score: Score | null;
  silent: boolean;
}) {
  const own = !score;
  const shown: Score = {
    ...(score ?? {
      kind: "frets",
      strings: 6,
      range: [60, 60],
      bar: () => null,
    }),
    // Room over the staff only where something is written there.
    marked: cells.some(({ ink }) => ink !== null && ink.notes.length > 0),
  };
  const sung = cells.some(({ ink }) => ink !== null && ink.sung.length > 0);
  const worded = hasWords(cells);
  return (
    <div
      className={cn(
        "flex flex-wrap items-stretch",
        silent ? "gap-y-[0.35em]" : "gap-y-[0.9em]",
      )}
    >
      {gluedGroups(cells, ({ cell }) => cell.glued).map((group) => {
        const shownCells = group.map(({ cell, tail, ink, repeats }) => (
          <StaffCell
            key={cell.id}
            cell={cell}
            tail={tail}
            score={silent || (own && !cell.tab) ? null : shown}
            ink={ink}
            worded={worded}
            sung={sung}
            silent={silent}
            repeats={repeats}
          />
        ));
        return group.length === 1 ? (
          shownCells
        ) : (
          // Wider than the page, they part after all: the word is the only place to.
          <div
            key={`glued-${group[0]?.cell.id}`}
            className="flex min-w-0 max-w-full flex-wrap items-stretch gap-y-[inherit]"
            style={{
              flexGrow: group.length,
              minWidth: `min(100%, ${group.reduce((sum, { ink }) => sum + staffWidth(ink), 0)}px)`,
            }}
          >
            {shownCells}
          </div>
        );
      })}
    </div>
  );
}

function inkOf(cell: Cell, score: Score | null): Ink | null {
  const start = cell.spans[0]?.start;
  // The author's own tab stands in the text; a chosen part goes over it.
  if (cell.tab && !score) {
    return barInk(cell.tab.bar, "frets");
  }
  return start === undefined
    ? null
    : (score?.bar(Math.floor(start + 1e-6)) ?? null);
}

function RowView({ row }: { row: Row }) {
  switch (row.kind) {
    case "ascii":
      return <TabView lines={row.lines} />;
    case "words":
      return <p className="text-pretty leading-[1.5]">{row.text}</p>;
    case "tab":
      return (
        <Stream
          cells={row.cells.map((cell) => ({ cell, tail: [] }))}
          score={null}
        />
      );
    case "chords":
      return <ChordGrid cells={row.cells} />;
    case "bars": {
      const tail = tailOf(row.cells);
      return (
        <p className="text-balance leading-[2.5]">
          {gluedGroups(row.cells.slice(0, tail), ({ glued }) => glued).map(
            (cells) => (
              <span
                key={cells[0]?.id}
                className={cells.length > 1 ? "whitespace-nowrap" : undefined}
              >
                {cells.map((cell) => (
                  <TextCell key={cell.id} cell={cell} />
                ))}
              </span>
            ),
          )}
          {/* Words inside still wrap; the chords after them do not leave them. */}
          <span className="whitespace-nowrap">
            {row.cells.slice(tail).map((cell, index, { length }) => (
              <TextCell key={cell.id} cell={kept(cell, index === length - 1)} />
            ))}
          </span>
        </p>
      );
    }
  }
}

/** More chords than this after the last word may start a line of their own. */
const MAX_GLUED = 3;

/** The cell with the last words of a line: chords played after them stay on its row. */
function tailOf(cells: readonly Cell[]): number {
  const last = cells.findLastIndex(({ pieces }) =>
    pieces.some(({ text }) => text.trim()),
  );
  if (cells.length - 1 - last > MAX_GLUED) {
    return cells.length;
  }
  let from = last;
  while (cells[from - 1]?.glued) {
    from--;
  }
  return from;
}

/** A plain space would let the row break before the chord after it; the last one is not needed. */
const kept = (cell: Cell, isLast: boolean): Cell => ({
  ...cell,
  pieces: cell.pieces
    .map((piece, index) => ({
      ...piece,
      text: piece.text.replace(
        /\s+$/,
        isLast && index === cell.pieces.length - 1 ? "" : "\u00a0",
      ),
    }))
    .filter(({ chord, text }) => chord || text),
});

function TextCell({ cell }: { cell: Cell }) {
  return (
    <span data-cell={cell.id} className="cursor-pointer">
      <Pieces pieces={cell.pieces} />
      <Times cell={cell} />
    </span>
  );
}

/** Bars without words, the way Chordify shows them: equal squares in a row of four. */
function ChordGrid({ cells }: { cells: Cell[] }) {
  const chordOf = (index: number, at: number) =>
    cells[index]?.pieces.filter(({ chord }) => chord).at(at)?.chord;
  return (
    <div className="mb-[0.9em] grid max-w-3xl grid-cols-4 gap-1.5 last:mb-0 sm:grid-cols-8">
      {cells.map((cell, index) => (
        <div
          key={cell.id}
          data-cell={cell.id}
          className="relative flex h-[2.6em] cursor-pointer items-center justify-around overflow-hidden rounded-xl bg-surface-2/60"
        >
          {cell.pieces.map((piece, at) =>
            piece.chord ? (
              <ChordName
                // Index as key: chords are positional
                key={at}
                chord={piece.chord}
                className={cn(
                  cell.pieces.length === 1 &&
                    chordOf(index - 1, -1) === piece.chord &&
                    "opacity-45",
                )}
              />
            ) : null,
          )}
          <Times cell={cell} />
        </div>
      ))}
    </div>
  );
}

/** Room for the name of a chord over a bar of rest, in letters. */
const REST_WIDTH = 4.2;

function StaffCell({
  cell,
  tail,
  score,
  ink,
  worded,
  sung,
  silent,
  repeats,
}: {
  cell: Cell;
  tail: Piece[];
  score: Score | null;
  ink: Ink | null;
  /** Somebody sings in this stretch: chords of silent bars stand level with the others. */
  worded: boolean;
  sung: boolean;
  /** The part rests here and in the bars around. */
  silent: boolean;
  /** The chord of the bar before rings on. */
  repeats: boolean;
}) {
  // Words before the very first bar: the staff has not begun yet.
  const pickup = cell.spans.length === 0;
  const chords = cell.pieces.filter(({ chord }) => chord);
  return (
    <div
      data-cell={cell.id}
      className={cn(
        "-ml-px relative flex min-w-0 break-inside-avoid max-w-full cursor-pointer flex-col justify-end",
        pickup ? "grow-0" : "max-w-[26rem] grow",
        repeats && "[&_[data-chord]]:opacity-45",
      )}
      style={
        pickup
          ? undefined
          : {
              minWidth: silent
                ? `${Math.max(1, chords.length) * REST_WIDTH}em`
                : `min(100%, ${staffWidth(ink)}px)`,
            }
      }
    >
      {worded ? (
        <span
          className={cn(
            "-mb-[0.25em] flex items-end justify-between gap-[1em] pt-[0.55em] pr-[0.5em] leading-[2.45]",
            !pickup && "pl-2",
          )}
        >
          <span>
            <Pieces pieces={trimmed(cell.pieces)} />
            {/* Keeps the height of a line of words in a silent bar. */}
            {"\u200b"}
            <Times cell={cell} />
          </span>
          {tail.length > 0 && (
            <span>
              <Pieces pieces={trimmed(tail)} />
            </span>
          )}
        </span>
      ) : (
        (chords.length > 0 || cell.times) && (
          <span className="flex pb-[0.3em] pl-2">
            {chords.map(({ chord }, index) => (
              // Index as key: chords are positional
              <span key={index} className="relative flex-1">
                <ChordName chord={chord ?? ""} />
              </span>
            ))}
            <Times cell={cell} />
          </span>
        )
      )}
      {silent && !pickup && (
        <span
          aria-hidden
          className="mt-[0.35em] mb-[0.5em] flex h-2 items-center border-(--staff-line) border-x"
        >
          <span className="h-px flex-1 bg-(--staff-line)" />
        </span>
      )}
      {score && (
        <span className={cn("block", pickup && "opacity-0")} aria-hidden>
          <Staff score={score} ink={ink} sung={sung} />
        </span>
      )}
    </div>
  );
}

/** A bar of a score begins at its line, whatever space the text had there. */
const trimmed = ([first, ...rest]: Piece[]): Piece[] =>
  first ? [{ ...first, text: first.text.trimStart() }, ...rest] : [];

function Pieces({ pieces }: { pieces: Piece[] }) {
  return pieces.map((piece, index) => (
    <span
      // Index as key: words are positional
      key={index}
      className={cn(
        "relative whitespace-pre-wrap",
        // A chord without words is a box of its own: an empty line of text would always wrap.
        !piece.text && "inline-block leading-[1.35]",
      )}
      style={{ paddingRight: overhang(piece) }}
    >
      {piece.chord && (
        <ChordName
          chord={piece.chord}
          className="absolute bottom-full left-0"
        />
      )}
      {piece.text || "\u200b"}
    </span>
  ));
}

function Times({ cell }: { cell: Cell }) {
  return cell.times && cell.times > 1 ? (
    <span className="ml-1.5 align-middle font-medium text-[0.7em] text-muted-foreground tabular-nums">
      ×{cell.times}
    </span>
  ) : null;
}

/** A tap shows its shape; what is not a chord («x3, коротко») is only a note. */
function ChordName({
  chord,
  className,
}: {
  chord: string;
  className?: string;
}) {
  const t = useTranslations("player");
  const classes = cn(
    "whitespace-nowrap font-semibold text-[0.88em] text-chord leading-[1.35] tracking-[-0.01em]",
    className,
  );
  return chordKey(chord) ? (
    <button
      type="button"
      data-chord={chord}
      aria-label={t("chord", { chord })}
      className={cn(
        classes,
        "rounded-[0.3em] outline-none before:absolute before:-inset-x-1.5 before:-top-2.5 before:-bottom-1 before:content-[''] hover:underline hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring",
      )}
    >
      {chord}
    </button>
  ) : (
    <span className={cn(classes, "font-medium text-muted-foreground")}>
      {chord}
    </span>
  );
}
