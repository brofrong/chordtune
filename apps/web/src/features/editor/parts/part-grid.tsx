"use client";

import type { TabBar } from "@chordtune/chord-sheet";
import {
  memo,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { SongPlayer } from "@/features/player/engine";
import { cn } from "@/lib/utils";

import { barStarts, type Place, type Span } from "./edit";
import { FretBar } from "./fret-row";
import {
  DrumBar,
  LaneGrid,
  type NoteDrag,
  pitchLabel,
  RollBar,
} from "./lane-row";
import {
  barAt,
  type BarBox,
  findBar,
  layoutRows,
  rowAt,
  type RowBox,
  rowsHeight,
  tickOfX,
  xOfTick,
} from "./layout";
import type { EditPart } from "./part";
import {
  barNotes,
  CHORD_Y,
  HEAD,
  laneAt,
  type Lanes,
  lanesOf,
  laneY,
  NOTE_X,
  NUMBER_Y,
} from "./staff-geometry";

export type Cursor = Place & {
  /** A string, a drum or a pitch. */
  voice: number;
};

export type Point = Cursor & {
  /** Pointed at the right end of a note: for making it longer. */
  xInBar: number;
  box: BarBox;
};

export type BarHead = {
  chords: readonly { at: number; chord: string }[];
  label: string | null;
};

const OVERSCAN = 400;

export type PartGridProps = {
  part: EditPart;
  /** Bars of the song. */
  count: number;
  heads: readonly BarHead[];
  cursor: Cursor;
  selection: Span | null;
  /** Ticks between the lines of a drum grid or a piano roll. */
  step: number;
  compact: boolean;
  /** Drums that have a line, from top to bottom. */
  drums: number[];
  drumName: (midi: number) => string;
  player: SongPlayer;
  drag: NoteDrag | null;
  selectedNote: string | null;
  onPoint: (point: Point, event: ReactPointerEvent<HTMLElement>) => void;
  onDrag: (point: Point, event: ReactPointerEvent<HTMLElement>) => void;
  onDrop: (event: ReactPointerEvent<HTMLElement>) => void;
};

/** The bars of a part in rows. Only the rows near the screen exist, so a long song stays quick. */
export function PartGrid(props: PartGridProps) {
  const { part, count, cursor, selection, compact, player, drums } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState({ top: 0, bottom: 1200 });

  useLayoutEffect(() => {
    const element = scroller.current;
    const inner = sheet.current;
    if (!element || !inner) {
      return;
    }
    const measure = () => {
      setWidth(inner.clientWidth);
      look();
    };
    const look = () =>
      setView((current) => {
        const top = Math.floor((element.scrollTop - OVERSCAN) / 200) * 200;
        const bottom =
          Math.ceil(
            (element.scrollTop + element.clientHeight + OVERSCAN) / 200,
          ) * 200;
        return current.top === top && current.bottom === bottom
          ? current
          : { top, bottom };
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", look, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", look);
    };
  }, []);

  const notation = lanesOf(part, 0, 0, { compact, drums }).notation;
  const gutter = notation === "frets" ? 0 : compact ? 34 : 44;
  // Only a piano roll makes room for the cursor.
  const roll = notation === "pitches";
  const pitch = roll ? cursor.voice : null;
  const pitchBar = roll ? cursor.bar : 0;
  const lanes = useMemo(
    () => (first: number, last: number) =>
      lanesOf(part, first, last, {
        compact,
        drums,
        cursor: pitch === null ? null : { bar: pitchBar, voice: pitch },
      }),
    [part, compact, drums, pitch, pitchBar],
  );
  const rows = useMemo(
    () =>
      width > 0
        ? layoutRows(part, count, {
            width: width - gutter,
            quarterWidth:
              notation === "frets" ? (compact ? 34 : 38) : compact ? 74 : 62,
            minBeat: compact ? 26 : 22,
            maxBars: compact ? 2 : width > 1000 ? 5 : 4,
            pad: notation === "frets" ? 6 : 0,
            even: notation !== "frets",
            rowHeight: (first, last) => lanes(first, last).height,
          })
        : [],
    [part, count, width, gutter, notation, compact, lanes],
  );
  const starts = barStarts(part);

  // The cursor stays on the screen.
  const cursorRow = findBar(rows, cursor.bar);
  const cursorY = cursorRow?.row.y ?? 0;
  const cursorHeight = cursorRow?.row.height ?? 0;
  useEffect(() => {
    const element = scroller.current;
    if (!element || cursorHeight === 0) {
      return;
    }
    if (cursorY < element.scrollTop) {
      element.scrollTop = cursorY - 8;
    } else if (
      cursorY + cursorHeight >
      element.scrollTop + element.clientHeight
    ) {
      element.scrollTop = Math.min(
        cursorY - 8,
        cursorY + cursorHeight - element.clientHeight + 16,
      );
    }
  }, [cursorY, cursorHeight, cursor.bar]);

  // The line that runs along while the song plays.
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let shown = -1;
    return player.onFrame((place) => {
      const element = line.current;
      if (!element) {
        return;
      }
      const { playing } = player.getState();
      const bar = Math.floor(place + 1e-6);
      const found = playing ? findBar(rows, bar) : null;
      element.style.opacity = found ? "1" : "0";
      if (!found) {
        shown = -1;
        return;
      }
      const x =
        gutter +
        found.box.x +
        xOfTick(found.box, (place - bar) * found.box.ticks) +
        (notation === "frets" ? NOTE_X : 0);
      element.style.transform = `translate(${x}px, ${found.row.y + HEAD - 10}px)`;
      element.style.height = `${found.row.height - HEAD + 4}px`;
      if (found.index !== shown) {
        shown = found.index;
        const box = scroller.current;
        if (
          box &&
          (found.row.y < box.scrollTop ||
            found.row.y + found.row.height > box.scrollTop + box.clientHeight)
        ) {
          box.scrollTo({ top: found.row.y - 8, behavior: "smooth" });
        }
      }
    });
  }, [player, rows, gutter, notation]);

  const pointAt = (event: ReactPointerEvent<HTMLElement>): Point | null => {
    const rect = sheet.current?.getBoundingClientRect();
    if (!rect) {
      return null;
    }
    const y = event.clientY - rect.top;
    const x = event.clientX - rect.left - gutter;
    const row = rows[rowAt(rows, y)];
    const box = row && barAt(row, x);
    const first = row?.bars[0];
    const last = row?.bars.at(-1);
    if (!row || !box || !first || !last) {
      return null;
    }
    const own = lanes(first.bar, last.bar);
    const xInBar = x - box.x;
    // A tap a little before a digit still means it.
    const tick = tickOfX(box, xInBar - (notation === "frets" ? 1 : 0));
    return {
      bar: box.bar,
      tick,
      voice: own.voices[laneAt(own, y - row.y)] ?? 0,
      xInBar,
      box,
    };
  };

  const visible = rows.filter(
    (row) => row.y + row.height > view.top && row.y < view.bottom,
  );

  return (
    <div
      ref={scroller}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-6 md:pr-[var(--video-side,2rem)] md:pl-8"
    >
      {/* Keys are read for the whole editor. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events */}
      <div
        ref={sheet}
        data-testid="part-grid"
        className="relative mx-auto max-w-6xl cursor-pointer select-none"
        style={{ height: rowsHeight(rows) }}
        onPointerDown={(event) => {
          if (event.pointerType === "touch" || event.button !== 0) {
            return;
          }
          const point = pointAt(event);
          if (point) {
            event.currentTarget.setPointerCapture(event.pointerId);
            props.onPoint(point, event);
          }
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== "touch" && event.buttons & 1) {
            const point = pointAt(event);
            if (point) {
              props.onDrag(point, event);
            }
          }
        }}
        onPointerUp={(event) => {
          if (event.pointerType !== "touch") {
            props.onDrop(event);
          }
        }}
        onClick={(event) => {
          // A finger scrolls too, so only a finished tap counts.
          const touch = event.nativeEvent as globalThis.PointerEvent;
          if (touch.pointerType === "touch") {
            const pointer = event as unknown as ReactPointerEvent<HTMLElement>;
            const point = pointAt(pointer);
            if (point) {
              props.onPoint(point, pointer);
              props.onDrop(pointer);
            }
          }
        }}
      >
        {visible.map((row) => {
          const first = row.bars[0]?.bar ?? 0;
          const last = row.bars.at(-1)?.bar ?? first;
          const from = starts[first] ?? 0;
          const to = starts[last + 1] ?? Infinity;
          const inRow = selection && selection.from < to && selection.to > from;
          return (
            <Row
              key={first}
              row={row}
              part={part}
              bars={part.bars}
              heads={props.heads}
              lanes={lanes(first, last)}
              starts={starts}
              gutter={gutter}
              width={width}
              step={props.step}
              drumName={props.drumName}
              cursor={cursor.bar >= first && cursor.bar <= last ? cursor : null}
              from={inRow ? Math.max(selection.from, from) : null}
              to={inRow ? Math.min(selection.to, to) : null}
              drag={
                props.drag && props.drag.start >= from && props.drag.start < to
                  ? props.drag
                  : null
              }
              selectedNote={props.selectedNote}
            />
          );
        })}
        <div
          ref={line}
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 w-0.5 rounded-full bg-chord opacity-0"
        />
      </div>
    </div>
  );
}

type RowProps = {
  row: RowBox;
  part: EditPart;
  bars: readonly TabBar[];
  heads: readonly BarHead[];
  lanes: Lanes;
  starts: readonly number[];
  gutter: number;
  width: number;
  step: number;
  drumName: (midi: number) => string;
  cursor: Cursor | null;
  from: number | null;
  to: number | null;
  drag: NoteDrag | null;
  selectedNote: string | null;
};

const sameHead = (a: BarHead | undefined, b: BarHead | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.label === b.label &&
    a.chords.length === b.chords.length &&
    a.chords.every(
      ({ at, chord }, i) =>
        b.chords[i]?.at === at && b.chords[i].chord === chord,
    ));

/** A row is drawn again only when its own bars, place or cursor change. */
function sameRow(a: RowProps, b: RowProps): boolean {
  return (
    a.cursor === b.cursor &&
    a.from === b.from &&
    a.to === b.to &&
    a.drag === b.drag &&
    (a.selectedNote === b.selectedNote || (!a.cursor && !b.cursor)) &&
    a.gutter === b.gutter &&
    a.width === b.width &&
    a.step === b.step &&
    a.row.y === b.row.y &&
    a.row.height === b.row.height &&
    a.row.bars.length === b.row.bars.length &&
    a.lanes.voices.join() === b.lanes.voices.join() &&
    a.row.bars.every((bar, i) => {
      const other = b.row.bars[i];
      return (
        other?.bar === bar.bar &&
        other.x === bar.x &&
        other.width === bar.width &&
        sameHead(a.heads[bar.bar], b.heads[bar.bar]) &&
        a.bars[bar.bar] === b.bars[bar.bar] &&
        a.bars[bar.bar + 1] === b.bars[bar.bar + 1] &&
        a.starts[bar.bar] === b.starts[bar.bar]
      );
    })
  );
}

const Row = memo(function Row({
  row,
  part,
  bars,
  heads,
  lanes,
  starts,
  gutter,
  width,
  step,
  drumName,
  cursor,
  from,
  to,
  drag,
  selectedNote,
}: RowProps) {
  const last = row.bars.at(-1);
  const right = last ? last.x + last.width : 0;
  const frets = lanes.notation === "frets";
  const top = frets ? laneY(lanes, 0) : HEAD;
  const bottom = frets
    ? laneY(lanes, lanes.voices.length - 1)
    : HEAD + lanes.voices.length * lanes.gap;

  const xAt = (tick: number) => {
    const box =
      row.bars.findLast((bar) => (starts[bar.bar] ?? 0) <= tick) ?? row.bars[0];
    return box ? box.x + xOfTick(box, tick - (starts[box.bar] ?? 0)) : 0;
  };
  const cursorBox = cursor && row.bars.find((bar) => bar.bar === cursor.bar);
  const cursorLane = cursor ? lanes.voices.indexOf(cursor.voice) : -1;

  return (
    <svg
      width={width}
      height={row.height}
      className="absolute left-0 block overflow-visible"
      style={{ top: row.y }}
      aria-hidden
    >
      {!frets &&
        lanes.voices.map((voice, i) =>
          lanes.notation === "drums" || voice % 12 === 0 ? (
            <text
              key={voice}
              x={gutter - 6}
              y={laneY(lanes, i)}
              dy="0.35em"
              textAnchor="end"
              className="fill-muted-foreground text-[10px]"
            >
              {lanes.notation === "drums" ? drumName(voice) : pitchLabel(voice)}
            </text>
          ) : null,
        )}
      <g transform={`translate(${gutter}, 0)`}>
        {frets
          ? lanes.voices.map((voice, i) => (
              <line
                key={voice}
                x1={0}
                x2={right}
                y1={laneY(lanes, i)}
                y2={laneY(lanes, i)}
                className="stroke-muted-foreground/35"
              />
            ))
          : null}
        {!frets && <LaneGrid boxes={row.bars} lanes={lanes} step={step} />}

        {cursorBox && (
          <rect
            x={cursorBox.x}
            y={top - 8}
            width={cursorBox.width}
            height={bottom - top + 16}
            rx={8}
            className="fill-foreground/5"
          />
        )}
        {from !== null && to !== null && (
          <rect
            data-testid="selection"
            x={xAt(from)}
            y={top - 8}
            width={Math.max(
              4,
              to >= (starts[(last?.bar ?? 0) + 1] ?? 0)
                ? right - xAt(from)
                : xAt(to) - xAt(from),
            )}
            height={bottom - top + 16}
            rx={6}
            className="fill-primary/25"
          />
        )}

        {row.bars.map((box) => {
          const head = heads[box.bar];
          const number = box.bar + 1;
          return (
            <g key={box.bar}>
              <text
                x={box.x + 2}
                y={NUMBER_Y}
                className="fill-muted-foreground/70 text-[9px] tabular-nums"
              >
                {number}
              </text>
              {head?.label && (
                <text
                  x={box.x + 8 + String(number).length * 6}
                  y={NUMBER_Y}
                  className="fill-foreground font-semibold text-[11px]"
                >
                  {head.label}
                </text>
              )}
              {head?.chords.map(({ at, chord }) => (
                <text
                  key={at}
                  x={box.x + xOfTick(box, at * box.ticks) + (frets ? 5 : 2)}
                  y={CHORD_Y}
                  className="fill-chord font-semibold text-[12px]"
                >
                  {chord}
                </text>
              ))}
              <line
                x1={box.x}
                x2={box.x}
                y1={top}
                y2={bottom}
                className="stroke-muted-foreground/80"
              />
              {frets ? (
                <FretBar
                  bar={bars[box.bar]}
                  next={box === last ? undefined : bars[box.bar + 1]}
                  box={box}
                  lanes={lanes}
                />
              ) : lanes.notation === "drums" ? (
                <DrumBar
                  notes={barNotes(part, box.bar)}
                  box={box}
                  lanes={lanes}
                  step={step}
                />
              ) : (
                <RollBar
                  notes={barNotes(part, box.bar)}
                  offset={starts[box.bar] ?? 0}
                  box={box}
                  lanes={lanes}
                  selected={cursor ? selectedNote : null}
                  drag={drag}
                />
              )}
            </g>
          );
        })}
        <line
          x1={right}
          x2={right}
          y1={top}
          y2={bottom}
          className="stroke-muted-foreground/80"
        />
        {cursor && cursorBox && cursorLane >= 0 && (
          <rect
            data-testid="cursor"
            x={
              cursorBox.x +
              xOfTick(cursorBox, cursor.tick) +
              (frets ? NOTE_X - 10 : 0)
            }
            y={laneY(lanes, cursorLane) - (frets ? 9 : lanes.gap / 2)}
            width={
              frets
                ? 20
                : Math.max(
                    8,
                    xOfTick(cursorBox, cursor.tick + step) -
                      xOfTick(cursorBox, cursor.tick),
                  )
            }
            height={frets ? 18 : lanes.gap - 1}
            rx={5}
            className={cn("stroke-2 stroke-chord", "fill-chord/10")}
          />
        )}
      </g>
    </svg>
  );
}, sameRow);
