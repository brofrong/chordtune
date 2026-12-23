import { NOTE_NAMES } from "@chordtune/chord-sheet";

import { cn } from "@/lib/utils";

import type { BarBox } from "./layout";
import { xOfTick } from "./layout";
import { type GridNote, QUARTER } from "./notes";
import { HEAD, type Lanes, laneY } from "./staff-geometry";

export type NoteDrag = {
  /** Ticks from the start of the part, and the voice, of the note as it was. */
  start: number;
  voice: number;
  by: number;
  up: number;
  grow: number;
};

const BLACK = new Set([1, 3, 6, 8, 10]);

/** The lines a drum grid and a piano roll are drawn on. */
export function LaneGrid({
  boxes,
  lanes,
  step,
}: {
  boxes: readonly BarBox[];
  lanes: Lanes;
  /** Ticks between the lines. */
  step: number;
}) {
  const last = boxes.at(-1);
  const width = last ? last.x + last.width : 0;
  const bottom = HEAD + lanes.voices.length * lanes.gap;
  return (
    <g>
      {lanes.voices.map((voice, i) => (
        <rect
          key={voice}
          x={0}
          y={HEAD + i * lanes.gap}
          width={width}
          height={lanes.gap - 1}
          className={
            (lanes.notation === "drums" ? i % 2 === 1 : BLACK.has(voice % 12))
              ? "fill-surface-2/45"
              : "fill-surface-2/80"
          }
        />
      ))}
      {boxes.flatMap((box) =>
        Array.from({ length: Math.ceil(box.ticks / step) }, (_, i) => {
          const x = box.x + xOfTick(box, i * step);
          return (
            <line
              key={`${box.bar}:${i}`}
              x1={x}
              x2={x}
              y1={HEAD}
              y2={bottom}
              strokeWidth={(i * step) % QUARTER === 0 ? 1.5 : 1}
              className={
                (i * step) % QUARTER === 0
                  ? "stroke-muted-foreground/45"
                  : "stroke-background"
              }
            />
          );
        }),
      )}
    </g>
  );
}

export function DrumBar({
  notes,
  box,
  lanes,
  step,
}: {
  notes: readonly GridNote[];
  box: BarBox;
  lanes: Lanes;
  step: number;
}) {
  const width = Math.max(
    7,
    Math.min(22, xOfTick(box, step) - xOfTick(box, 0) - 3),
  );
  return (
    <g>
      {notes.map((note) => {
        const lane = lanes.voices.indexOf(note.pitch ?? 0);
        return (
          <rect
            key={`${note.start}:${note.pitch}`}
            x={box.x + xOfTick(box, note.start) + 1.5}
            y={HEAD + lane * lanes.gap + 2}
            width={width}
            height={lanes.gap - 5}
            rx={4}
            className="fill-primary"
          />
        );
      })}
    </g>
  );
}

export function RollBar({
  notes,
  offset,
  box,
  lanes,
  selected,
  drag,
}: {
  notes: readonly GridNote[];
  /** Ticks from the start of the part. */
  offset: number;
  box: BarBox;
  lanes: Lanes;
  /** `start:pitch` of the note under the cursor. */
  selected: string | null;
  drag: NoteDrag | null;
}) {
  return (
    <g>
      {notes.map((note) => {
        const pitch = note.pitch ?? 0;
        const moved =
          drag && drag.start === offset + note.start && drag.voice === pitch
            ? drag
            : null;
        const lane = lanes.voices.indexOf(pitch) - (moved?.up ?? 0);
        const start = note.start + (moved?.by ?? 0);
        const x = xOfTick(box, start);
        const end = xOfTick(
          box,
          Math.min(box.ticks, note.end + (moved?.by ?? 0) + (moved?.grow ?? 0)),
        );
        const own = `${offset + note.start}:${pitch}` === selected;
        return (
          <g key={`${note.start}:${pitch}`}>
            <rect
              x={box.x + x + 0.5}
              y={HEAD + lane * lanes.gap + 0.5}
              width={Math.max(4, end - x - 1)}
              height={lanes.gap - 2}
              rx={3}
              className={cn(
                note.tie ? "fill-primary/60" : "fill-primary",
                own && "stroke-2 stroke-foreground",
              )}
            />
            {note.props.syllable && (
              <text
                x={box.x + x + 2}
                y={laneY(lanes, lane) - lanes.gap / 2 - 1}
                className="fill-foreground text-[10px]"
              >
                {note.props.syllable}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

export const pitchLabel = (midi: number) =>
  `${NOTE_NAMES[midi % 12] ?? ""}${Math.floor(midi / 12) - 1}`;
