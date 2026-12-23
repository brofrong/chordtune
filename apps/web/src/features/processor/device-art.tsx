import {
  FX_MODULES,
  fxKnobPosition,
  type FxNumberParam,
  type FxSlot,
} from "@chordtune/audio";
import { useId } from "react";

import { cn } from "@/lib/utils";

import { ART_HEIGHT, artWidth, paintOf } from "./device-look";

const INK = "var(--on-pastel)";
/** The glyph on a pedal: a line in ink. */
const line = {
  fill: "none",
  stroke: INK,
  strokeWidth: 2.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** Where the pointer of a knob looks, clockwise from the top. */
const SWEEP_DEG = 270;
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * A device as a drawing: its shape and colour say what it is, its little knobs stand where the
 * real ones do, the lamp is lit while it works.
 */
export function DeviceArt({
  slot,
  className,
}: {
  slot: FxSlot;
  className?: string;
}) {
  const { a, b } = paintOf(slot);
  const width = artWidth(slot.type);
  return (
    <svg
      viewBox={`0 0 ${width} ${ART_HEIGHT}`}
      aria-hidden
      className={cn(
        "h-full w-auto transition-[opacity,filter] duration-200",
        !slot.enabled && "opacity-45 saturate-50",
        className,
      )}
      style={{ "--a": a, "--b": b } as React.CSSProperties}
    >
      <Body slot={slot} />
    </svg>
  );
}

/** The sign of a device writ large, for the room beside its knobs. */
export function Faceplate({
  slot,
  className,
}: {
  slot: FxSlot;
  className?: string;
}) {
  const id = useId();
  if (slot.type === "amp") {
    return (
      <div
        aria-hidden
        className={cn(
          "relative overflow-hidden rounded-2xl bg-(--ink)/90",
          className,
        )}
      >
        <svg className="absolute inset-0 size-full">
          <pattern
            id={id}
            width={WEAVES[slot.params.voice].size}
            height={WEAVES[slot.params.voice].size}
            patternUnits="userSpaceOnUse"
            patternTransform="scale(2.2)"
          >
            <Weave kind={slot.params.voice} />
          </pattern>
          <rect width="100%" height="100%" fill={`url(#${id})`} />
        </svg>
      </div>
    );
  }
  return (
    <div
      aria-hidden
      className={cn("relative rounded-2xl bg-(--ink)/8", className)}
      style={{ "--on-pastel": "var(--ink)" } as React.CSSProperties}
    >
      <svg
        viewBox={slot.type === "fuzz" ? "20 20 60 60" : "4 32 68 44"}
        className="absolute inset-0 m-auto h-3/5 max-h-32 w-auto max-w-4/5"
      >
        {slot.type === "fuzz" ? (
          <path {...line} d="M27 50q23 15 46 0M36 34h.01M64 34h.01" />
        ) : slot.type === "wah" ? (
          <path {...line} d="M12 66Q28 66 34 46T42 46Q48 66 64 66" />
        ) : (
          <Glyph slot={slot} />
        )}
      </svg>
    </div>
  );
}

function Body({ slot }: { slot: FxSlot }) {
  switch (slot.type) {
    case "amp":
      return <Amp slot={slot} />;
    case "cabinet":
      return <Cabinet slot={slot} />;
    case "fuzz":
      return <Fuzz slot={slot} />;
    case "wah":
      return <Wah slot={slot} />;
    default:
      return <Pedal slot={slot} />;
  }
}

function MiniKnob({
  slot,
  param,
  x,
  y,
  r,
}: {
  slot: FxSlot;
  param: string;
  x: number;
  y: number;
  r: number;
}) {
  const spec = (FX_MODULES[slot.type].params as Record<string, FxNumberParam>)[
    param
  ];
  const value = (slot.params as Record<string, number>)[param];
  const angle = round((fxKnobPosition(spec, value) - 0.5) * SWEEP_DEG);
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill={INK} />
      <line
        y1={-r + 1.6}
        y2={-r * 0.25}
        stroke="var(--a)"
        strokeWidth={r * 0.32}
        strokeLinecap="round"
        transform={`rotate(${angle})`}
      />
    </g>
  );
}

function Lamp({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <>
      {on && <circle cx={x} cy={y} r={6.5} fill="var(--led)" opacity={0.28} />}
      <circle
        cx={x}
        cy={y}
        r={3.4}
        fill={on ? "var(--led)" : INK}
        opacity={on ? 1 : 0.35}
      />
    </>
  );
}

function Footswitch({ x, y, r = 9.5 }: { x: number; y: number; r?: number }) {
  return (
    <>
      <circle cx={x} cy={y} r={r + 2.5} fill={INK} opacity={0.18} />
      <circle
        cx={x}
        cy={y}
        r={r}
        fill="color-mix(in oklab, var(--a) 30%, white)"
      />
      <circle cx={x} cy={y} r={r * 0.55} fill={INK} opacity={0.12} />
    </>
  );
}

/** Up to three knobs that say the most about the pedal. */
const FACE: Partial<Record<FxSlot["type"], readonly string[]>> = {
  gate: ["threshold"],
  compressor: ["threshold", "gain"],
  overdrive: ["drive", "tone", "level"],
  distortion: ["drive", "tone", "level"],
  chorus: ["rate", "depth"],
  flanger: ["rate", "depth", "feedback"],
  phaser: ["rate"],
  tremolo: ["rate", "depth"],
  delay: ["time", "feedback", "mix"],
  reverb: ["decay", "mix"],
  output: ["level"],
};

function Pedal({ slot }: { slot: FxSlot }) {
  const face = FACE[slot.type] ?? [];
  const r = face.length === 1 ? 10 : face.length === 2 ? 8.5 : 7;
  const gap = face.length === 2 ? 30 : 21;
  return (
    <>
      <rect x={2} y={2} width={72} height={108} rx={15} fill="var(--a)" />
      <path
        d="M2 74H74V95a15 15 0 0 1-15 15H17A15 15 0 0 1 2 95Z"
        fill="var(--b)"
        opacity={0.55}
      />
      {face.map((param, i) => (
        <MiniKnob
          key={param}
          slot={slot}
          param={param}
          x={38 + (i - (face.length - 1) / 2) * gap}
          y={20}
          r={r}
        />
      ))}
      <Glyph slot={slot} />
      <Lamp x={62} y={83} on={slot.enabled} />
      <Footswitch x={38} y={92} />
    </>
  );
}

/** One period and a half of a wave across the middle of the pedal. */
function wave(shape: (phase: number) => number, height: number, from = 12) {
  const to = 76 - from;
  const steps = 48;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / steps;
    const y = 53 - shape((i / steps) * Math.PI * 4) * height;
    return `${i ? "L" : "M"}${round(x)} ${round(y)}`;
  }).join("");
}

function Glyph({ slot }: { slot: FxSlot }) {
  switch (slot.type) {
    case "gate":
      return (
        <g {...line}>
          {[1, 1, 9, 15, 11, 6, 1, 1].map((half, i) => (
            <line
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              x1={14 + i * 6.9}
              x2={14 + i * 6.9}
              y1={53 - half}
              y2={53 + half}
              opacity={half === 1 ? 0.4 : 1}
            />
          ))}
        </g>
      );
    case "compressor":
      return (
        <g {...line}>
          <path d="M14 53H62" />
          <path d="M30 38l8 8 8-8M30 68l8-8 8 8" />
        </g>
      );
    case "overdrive":
      return (
        <path {...line} d={wave((x) => Math.tanh(Math.sin(x) * 2.2), 12)} />
      );
    case "distortion":
      return (
        <path {...line} d={wave((x) => Math.tanh(Math.sin(x) * 12), 12)} />
      );
    case "eq":
      return <EqGlyph slot={slot} />;
    case "chorus":
      return (
        <g {...line}>
          <path d={wave(Math.sin, 9)} />
          <path d={wave((x) => Math.sin(x - 1), 9)} opacity={0.4} />
        </g>
      );
    case "flanger":
      return (
        <path
          {...line}
          d={wave((x) => Math.sin((x * x) / 9) * (1 - x / 22), 12)}
        />
      );
    case "phaser":
      return (
        <g {...line}>
          <circle cx={38} cy={54} r={14} />
          <path d="M38 40a7 7 0 0 1 0 14 7 7 0 0 0 0 14" />
        </g>
      );
    case "tremolo":
      return (
        <g fill={INK}>
          {[2, 4, 6, 4, 2, 4, 6].map((r, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <circle key={i} cx={13 + i * 8.4} cy={54} r={r * 0.75} />
          ))}
        </g>
      );
    case "delay":
      return (
        <g fill={INK}>
          {[7, 5, 3.4, 2.2].map((r, i) => (
            <circle
              key={r}
              cx={17 + i * 14}
              cy={54}
              r={r}
              opacity={1 - i * 0.2}
            />
          ))}
        </g>
      );
    case "reverb":
      return <Space space={slot.params.space} />;
    case "output":
      return (
        <g {...line}>
          <path d="M26 47v13h7l9 8V39l-9 8Z" fill={INK} />
          <path d="M50 46q5 7 0 15" />
        </g>
      );
    default:
      return null;
  }
}

function Space({ space }: { space: FxSlot<"reverb">["params"]["space"] }) {
  switch (space) {
    case "spring":
      return (
        <path
          {...line}
          d="M10 54h5q3-13 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0h5"
          transform="translate(-1.5 0)"
        />
      );
    case "room":
      return (
        <g {...line}>
          <rect x={18} y={40} width={40} height={28} rx={3} />
          <path d="M18 40l12 8v12l-12 8M58 40l-12 8v12l12 8M30 48h16M30 60h16" />
        </g>
      );
    case "hall":
      return (
        <g {...line}>
          <path d="M20 66a18 18 0 0 1 36 0" />
          <path d="M12 66a26 26 0 0 1 52 0" opacity={0.45} />
          <circle cx={38} cy={64} r={3} fill={INK} />
        </g>
      );
    case "plate":
      return (
        <g {...line}>
          <rect x={14} y={42} width={48} height={24} rx={4} />
          <path d={wave(Math.sin, 4, 21)} transform="translate(0 1)" />
        </g>
      );
  }
}

function EqGlyph({ slot }: { slot: FxSlot<"eq"> }) {
  const { low, lowMid, highMid, high } = slot.params;
  return (
    <g>
      {[low, lowMid, highMid, high].map((db, i) => (
        // eslint-disable-next-line react/no-array-index-key
        <g key={i}>
          <line
            x1={17 + i * 14}
            x2={17 + i * 14}
            y1={16}
            y2={66}
            stroke={INK}
            strokeWidth={2.6}
            strokeLinecap="round"
            opacity={0.3}
          />
          <rect
            x={11.5 + i * 14}
            y={round(37.5 - (db / 15) * 20)}
            width={11}
            height={7}
            rx={3}
            fill={INK}
          />
        </g>
      ))}
    </g>
  );
}

function Fuzz({ slot }: { slot: FxSlot<"fuzz"> }) {
  return (
    <>
      <circle cx={50} cy={56} r={48} fill="var(--a)" />
      <circle
        cx={50}
        cy={56}
        r={42}
        fill="none"
        stroke="var(--b)"
        strokeWidth={2}
        opacity={0.6}
      />
      <MiniKnob slot={slot} param="drive" x={33} y={37} r={10} />
      <MiniKnob slot={slot} param="tone" x={67} y={37} r={10} />
      <path {...line} d="M27 57q23 15 46 0" />
      <Lamp x={72} y={78} on={slot.enabled} />
      <Footswitch x={50} y={84} />
    </>
  );
}

function Wah({ slot }: { slot: FxSlot<"wah"> }) {
  // The treadle leans towards the toe as the pedal is pressed.
  const lean = slot.params.mode === "pedal" ? slot.params.position / 100 : 0.5;
  return (
    <>
      <path
        d="M4 98 9 14Q10 2 21 2H41Q52 2 53 14L58 98Q58 110 46 110H16Q4 110 4 98Z"
        fill="var(--a)"
      />
      <g transform={`translate(0 ${round(4 - lean * 6)})`}>
        <path
          d="M14 68 17 16q1-6 7-6h14q6 0 7 6l3 52q0 5-5 5H19q-5 0-5-5Z"
          fill={INK}
          opacity={0.88}
        />
        <path
          d="M22 20H40M21 29H41M21 38H41M20 47H42M20 56H42M19 65H43"
          stroke="var(--a)"
          strokeWidth={2.4}
          strokeLinecap="round"
          opacity={0.75}
        />
      </g>
      <Lamp x={48} y={84} on={slot.enabled} />
      <Footswitch x={31} y={93} r={8.5} />
    </>
  );
}

const AMP_KNOBS = [
  "gain",
  "bass",
  "middle",
  "treble",
  "presence",
  "master",
] as const;

function Amp({ slot }: { slot: FxSlot<"amp"> }) {
  return (
    <>
      <path
        d="M46 13V9q0-5 5-5H89q5 0 5 5v4"
        fill="none"
        stroke="var(--muted-foreground)"
        strokeWidth={4}
        opacity={0.55}
      />
      <rect x={2} y={12} width={136} height={98} rx={16} fill="var(--a)" />
      <rect
        x={11}
        y={20}
        width={118}
        height={25}
        rx={9}
        fill="color-mix(in oklab, var(--a) 40%, white)"
      />
      {AMP_KNOBS.map((param, i) => (
        <MiniKnob
          key={param}
          slot={slot}
          param={param}
          x={24 + i * 18.4}
          y={32.5}
          r={6.6}
        />
      ))}
      <Cloth x={11} y={51} width={118} height={50} kind={slot.params.voice} />
      <Lamp x={116} y={89} on={slot.enabled} />
      <Footswitch x={70} y={88} r={8} />
    </>
  );
}

const WEAVES: Record<
  FxSlot<"amp">["params"]["voice"],
  { size: number; d: string }
> = {
  american: { size: 5, d: "M0 2.5H5" },
  jazz: { size: 6, d: "M3 3h.01" },
  chime: { size: 14, d: "M0 7 7 0 14 7 7 14Z" },
  british: { size: 7, d: "M-1 1 1-1M0 7 7 0M6 8 8 6" },
  highgain: { size: 7, d: "M3.5 0V7" },
  bass: { size: 9, d: "M0 0H9M0 0V9" },
};

function Weave({ kind }: { kind: FxSlot<"amp">["params"]["voice"] }) {
  return (
    <path
      d={WEAVES[kind].d}
      fill="none"
      stroke="var(--a)"
      strokeWidth={kind === "jazz" ? 2.4 : 1.4}
      strokeLinecap="round"
      opacity={0.42}
    />
  );
}

/** Speaker cloth: dark, woven in a way of its own for each family of amps. */
function Cloth({
  x,
  y,
  width,
  height,
  kind,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: FxSlot<"amp">["params"]["voice"];
}) {
  const id = useId();
  const weave = WEAVES[kind];
  return (
    <>
      <pattern
        id={id}
        width={weave.size}
        height={weave.size}
        patternUnits="userSpaceOnUse"
      >
        <Weave kind={kind} />
      </pattern>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={9}
        fill={INK}
        opacity={0.86}
      />
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={9}
        fill={`url(#${id})`}
      />
    </>
  );
}

type Cone = readonly [x: number, y: number, r: number];
const CONES: Partial<
  Record<FxSlot<"cabinet">["params"]["cab"], readonly Cone[]>
> = {
  "american-2x12": [
    [30, 52, 18],
    [74, 52, 18],
  ],
  "jazz-2x12": [
    [30, 52, 18],
    [74, 52, 18],
  ],
  "chime-2x12": [
    [30, 52, 18],
    [74, 52, 18],
  ],
  "british-4x12": [
    [31, 32, 16.5],
    [73, 32, 16.5],
    [31, 68, 16.5],
    [73, 68, 16.5],
  ],
  "modern-4x12": [
    [31, 32, 16.5],
    [73, 32, 16.5],
    [31, 68, 16.5],
    [73, 68, 16.5],
  ],
  "tweed-1x12": [[52, 49, 31]],
  "bass-8x10": [21, 42, 62, 83].flatMap((x) => [
    [x, 34, 9.6] as const,
    [x, 64, 9.6] as const,
  ]),
  "bass-1x15": [[52, 49, 36]],
};

function Cabinet({ slot }: { slot: FxSlot<"cabinet"> }) {
  const { cab } = slot.params;
  const cones = CONES[cab];
  return (
    <>
      <rect x={2} y={2} width={100} height={108} rx={16} fill="var(--a)" />
      {cones ? (
        <>
          <rect
            x={9}
            y={9}
            width={86}
            height={82}
            rx={11}
            fill="var(--b)"
            opacity={0.7}
          />
          {cones.map(([x, y, r]) => (
            <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
              <circle r={r} fill={INK} opacity={0.88} />
              <circle
                r={r * 0.68}
                fill="none"
                stroke="var(--a)"
                strokeWidth={1.4}
                opacity={0.5}
              />
              <circle r={r * 0.32} fill="var(--a)" opacity={0.8} />
            </g>
          ))}
        </>
      ) : cab === "acoustic-body" ? (
        <g transform="translate(52 50)">
          <path
            d="M0-42C17-42 23-31 21-20 19-10 31-3 31 13 31 31 17 41 0 41S-31 31-31 13C-31-3-19-10-21-20-23-31-17-42 0-42Z"
            fill="var(--b)"
          />
          <circle cy={-4} r={10} fill={INK} opacity={0.88} />
          <path {...line} strokeWidth={4} d="M-12 22H12" />
        </g>
      ) : cab === "direct" ? (
        <g {...line} strokeWidth={4}>
          <circle cx={26} cy={48} r={8} />
          <path d="M34 48H70M60 38l10 10-10 10" />
          <circle cx={80} cy={48} r={2} />
        </g>
      ) : (
        <g {...line} strokeWidth={4}>
          {[8, 26, 34, 14, 20, 10, 5].map((half, i) => (
            <line
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              x1={22 + i * 10}
              x2={22 + i * 10}
              y1={48 - half * 0.8}
              y2={48 + half * 0.8}
            />
          ))}
        </g>
      )}
      <Lamp x={86} y={100.5} on={slot.enabled} />
      <Footswitch x={52} y={99} r={6.5} />
    </>
  );
}
