import type { TabBar, TabBeat, TabNote } from "@chordtune/chord-sheet";

import { cn } from "@/lib/utils";

import type { BarBox } from "./layout";
import { HEAD, type Lanes, laneY, NOTE_X } from "./staff-geometry";

const STEM = 14;

const flags = (duration: number) => Math.max(0, Math.log2(duration / 4));

/** Strings with frets of one bar and its rhythm below. */
export function FretBar({
  bar,
  next,
  box,
  lanes,
}: {
  bar: TabBar | undefined;
  /** The bar after it in the row: a hammer or a slide may lead there. */
  next: TabBar | undefined;
  box: BarBox;
  lanes: Lanes;
}) {
  const beats = bar?.beats ?? [];
  const bottom = laneY(lanes, lanes.voices.length - 1);
  const at = (index: number) => {
    const beat = box.beats[index];
    return beat ? box.x + beat.x + NOTE_X : box.x + box.width + NOTE_X + 8;
  };
  /** The next note on the same string, where an effect ends. */
  const target = (index: number, note: TabNote) => {
    for (let i = index + 1; i < beats.length; i++) {
      const found = beats[i]?.notes.find((n) => n.string === note.string);
      if (found) {
        return { x: at(i), note: found };
      }
    }
    const found = next?.beats[0]?.notes.find((n) => n.string === note.string);
    return found ? { x: at(beats.length), note: found } : null;
  };

  return (
    <g>
      {beats.map((beat, i) => (
        // Beats have no identity of their own
        // oxlint-disable-next-line react/no-array-index-key
        <g key={i}>
          {beat.notes.length === 0 ? (
            <Rest
              beat={beat}
              x={at(i)}
              y={HEAD + (bottom - HEAD) / 2}
              alone={beats.length === 1}
            />
          ) : (
            <Stem
              beat={beat}
              x={at(i)}
              y={bottom + 10}
              joined={beamed(beats, box, i)}
              to={at(i + 1)}
            />
          )}
          {beat.palmMute && (
            <text
              x={at(i)}
              y={HEAD - 9}
              textAnchor="middle"
              className="fill-muted-foreground text-[8px]"
            >
              {beats[i - 1]?.palmMute ? "–" : "PM"}
            </text>
          )}
          {beat.text && (
            <text
              x={at(i)}
              y={HEAD - 9}
              className="fill-muted-foreground text-[9px]"
            >
              {beat.text}
            </text>
          )}
          {beat.notes.map((note) => (
            <Fret
              key={note.string}
              note={note}
              x={at(i)}
              y={laneY(lanes, note.string - 1)}
              target={target(i, note)}
            />
          ))}
        </g>
      ))}
    </g>
  );
}

function Fret({
  note,
  x,
  y,
  target,
}: {
  note: TabNote;
  x: number;
  y: number;
  target: { x: number; note: TabNote } | null;
}) {
  const { hammer, slide, bend, vibrato } = note.effects;
  const label = note.tie ? `(${note.fret})` : String(note.fret);
  const up =
    typeof target?.note.fret !== "number" ||
    typeof note.fret !== "number" ||
    target.note.fret >= note.fret;
  const middle = target ? (x + target.x) / 2 : x;
  return (
    <g>
      {target && hammer && (
        <g>
          <path
            d={`M ${x + 5} ${y - 6} Q ${middle} ${y - 13} ${target.x - 5} ${y - 6}`}
            className="fill-none stroke-muted-foreground"
          />
          <text
            x={middle}
            y={y - 11}
            textAnchor="middle"
            className="fill-muted-foreground text-[9px]"
          >
            {up ? "h" : "p"}
          </text>
        </g>
      )}
      {target && slide && (
        <line
          x1={x + 7}
          x2={target.x - 7}
          y1={y + (up ? 4 : -4)}
          y2={y - (up ? 4 : -4)}
          className="stroke-muted-foreground"
        />
      )}
      {!target && (hammer || slide) && (
        <text x={x + 7} y={y - 3} className="fill-muted-foreground text-[9px]">
          {hammer ? "h" : "/"}
        </text>
      )}
      {bend && (
        <text
          x={x + 7}
          y={y - 4}
          className="fill-chord font-semibold text-[9px]"
        >
          {Math.max(...bend) === 2 ? "↑½" : "↑"}
        </text>
      )}
      {vibrato && (
        <path
          d={`M ${x + 7} ${y} q 2 -3 4 0 t 4 0 t 4 0`}
          className="fill-none stroke-chord"
        />
      )}
      <text
        x={x}
        y={y}
        dy="0.35em"
        textAnchor="middle"
        paintOrder="stroke"
        className={cn(
          "stroke-[5px] stroke-background font-mono font-semibold text-[13px]",
          note.tie ? "fill-muted-foreground" : "fill-foreground",
        )}
      >
        {label}
      </text>
    </g>
  );
}

/** Whether a beat shares its beam with the next one: both short, in the same quarter. */
function beamed(beats: readonly TabBeat[], box: BarBox, index: number) {
  const short = (i: number) => {
    const beat = beats[i];
    return beat !== undefined && beat.duration >= 8 && beat.notes.length > 0;
  };
  const quarter = (i: number) => Math.floor((box.beats[i]?.tick ?? 0) / 480);
  const together = (a: number, b: number) =>
    short(a) && short(b) && quarter(a) === quarter(b);
  return {
    right: together(index, index + 1)
      ? Math.min(
          flags(beats[index]?.duration ?? 8),
          flags(beats[index + 1]?.duration ?? 8),
        )
      : 0,
    left: together(index - 1, index),
  };
}

function Stem({
  beat,
  x,
  y,
  joined,
  to,
}: {
  beat: TabBeat;
  x: number;
  y: number;
  joined: { right: number; left: boolean };
  to: number;
}) {
  if (beat.duration === 1) {
    return null;
  }
  const count = flags(beat.duration);
  const alone = joined.right === 0 && !joined.left;
  const bottom = y + STEM;
  return (
    <g className="stroke-muted-foreground/80">
      <line
        x1={x}
        x2={x}
        y1={beat.duration === 2 ? y + STEM / 2 : y}
        y2={bottom}
      />
      {Array.from({ length: count }, (_, i) => (
        <line
          // oxlint-disable-next-line react/no-array-index-key
          key={i}
          x1={x}
          x2={i < joined.right ? to : x + 5}
          y1={bottom - i * 4}
          y2={bottom - i * 4 - (alone ? 4 : 0)}
          strokeWidth={i < joined.right ? 2 : 1.2}
        />
      )).filter((_, i) => alone || i < joined.right || !joined.left)}
      {beat.dotted && (
        <circle
          cx={x + 4}
          cy={y + 5}
          r={1.4}
          className="fill-muted-foreground stroke-none"
        />
      )}
      {beat.tuplet && (
        <text
          x={x}
          y={bottom + 8}
          textAnchor="middle"
          className="fill-muted-foreground stroke-none text-[8px]"
        >
          {beat.tuplet}
        </text>
      )}
    </g>
  );
}

/** A whole empty bar shows nothing: the eye should find the notes. */
function Rest({
  beat,
  x,
  y,
  alone,
}: {
  beat: TabBeat;
  x: number;
  y: number;
  alone: boolean;
}) {
  if (alone) {
    return null;
  }
  const className = "fill-none stroke-muted-foreground/70";
  if (beat.duration <= 2) {
    return (
      <rect
        x={x - 5}
        y={y - 5}
        width={10}
        height={4}
        className="fill-muted-foreground/60"
      />
    );
  }
  if (beat.duration === 4) {
    return (
      <path
        d={`M ${x - 2} ${y - 9} l 5 6 l -4 4 l 5 6 q -6 -3 -4 3`}
        strokeWidth={1.5}
        className={className}
      />
    );
  }
  return (
    <g strokeWidth={1.3} className={className}>
      <path d={`M ${x + 4} ${y - 7} L ${x} ${y + 8}`} />
      {Array.from({ length: flags(beat.duration) }, (_, i) => (
        // oxlint-disable-next-line react/no-array-index-key
        <path key={i} d={`M ${x - 4} ${y - 6 + i * 5} q 3 4 7 0`} />
      ))}
    </g>
  );
}
