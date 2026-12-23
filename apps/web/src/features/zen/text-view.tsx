"use client";

import type { SongDoc, ZenModeId } from "@chordtune/chord-sheet";
import { useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import {
  Fragment,
  memo,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ActiveBeat, SongSound } from "@/features/rhythm/playback";
import { LineView, TabView } from "@/features/song/line-view";
import { tabBeatQuarters } from "@/features/tab/tab-layout";
import { TabStaff } from "@/features/tab/tab-staff";
import { cn } from "@/lib/utils";

import type { Cell } from "./breakdown";
import { ZenStrip } from "./zen-strip";
import {
  type ZenLine,
  zenOffset,
  zenPosition,
  zenRowGlide,
} from "./zen-timing";
import {
  clampNudge,
  type RowEmphasis,
  rowEmphasis,
  sectionStrip,
} from "./zen-view";

const ANCHOR = 0.34;
/** Below this many pixels of pointer movement, a drag on the paused text is still a tap. */
const DRAG_THRESHOLD_PX = 6;

/** How bright a row is, by its distance from the row currently playing. */
const EMPHASIS: Record<RowEmphasis, string> = {
  current: "opacity-100",
  next: "opacity-75",
  after: "opacity-55",
  later: "opacity-30",
  past: "opacity-15",
};

type RowRefs = RefObject<Map<string, HTMLElement>>;
type OnLine = (section: number, line: number, item: number | null) => void;
type OnBeat = (section: number, line: number, beat: ActiveBeat) => void;

/** The song as written. Memo'd: the text glides every frame, its rows change once a chord. */
const Rows = memo(function Rows({
  doc,
  current,
  mode,
  rows,
  onLine,
  onBeat,
}: {
  doc: SongDoc;
  current: Cell;
  mode: ZenModeId;
  rows: RowRefs;
  onLine: OnLine;
  onBeat: OnBeat;
}) {
  const { source, written } = current;
  // Every line of the document, in the order it is shown, so each one's brightness can be set
  // by its distance from the row currently playing.
  const rowIndex = useMemo(
    () =>
      new Map(
        doc.sections
          .flatMap((section, s) => section.lines.map((_, l) => `${s}:${l}`))
          .map((key, index) => [key, index]),
      ),
    [doc],
  );
  const currentRow = rowIndex.get(`${source.section}:${source.line}`) ?? -1;

  return doc.sections.map((section, sectionIndex) => (
    // Index as key: sections are positional
    <Fragment key={sectionIndex}>
      {section.label !== null && (
        <p
          className={cn(
            "pt-5 pb-1 font-semibold text-muted-foreground text-xs uppercase tracking-[0.1em] transition-opacity duration-500 md:text-center",
            sectionIndex < source.section ? "opacity-20" : "opacity-70",
          )}
        >
          {section.label}
        </p>
      )}
      {section.lines.map((line, lineIndex) => {
        const key = `${sectionIndex}:${lineIndex}`;
        const emphasis = rowEmphasis(rowIndex.get(key) ?? -1, currentRow);
        const isCurrent = emphasis === "current";
        return (
          // A row holds chord buttons, so it cannot be a <button>
          <div
            key={key}
            ref={(element) => {
              if (element) {
                rows.current.set(key, element);
              } else {
                rows.current.delete(key);
              }
            }}
            className={cn(
              "pointer-events-auto origin-left cursor-pointer rounded-xl py-2 text-xl wide:text-2xl outline-none transition-[opacity,transform] duration-500 focus-visible:ring-2 focus-visible:ring-chord/60 md:origin-center",
              EMPHASIS[emphasis],
              isCurrent && line.type === "line" && "scale-[1.04]",
            )}
            role="button"
            tabIndex={0}
            aria-current={isCurrent || undefined}
            onClick={() => onLine(sectionIndex, lineIndex, null)}
            onKeyDown={(event) => {
              if (
                event.target === event.currentTarget &&
                (event.key === "Enter" || event.key === " ")
              ) {
                event.preventDefault();
                onLine(sectionIndex, lineIndex, null);
              }
            }}
          >
            {line.type === "tab" ? (
              <TabView lines={line.lines} />
            ) : line.type === "alphatex" ? (
              <TabStaff
                block={line.block}
                activeBeat={isCurrent ? (written ?? null) : null}
                onBeat={(beat) => onBeat(sectionIndex, lineIndex, beat)}
              />
            ) : (
              <LineView
                items={line.items}
                activeItem={
                  isCurrent && source.kind === "chord" ? source.item : null
                }
                marks={mode === "strip" ? "dots" : "chips"}
                className="md:justify-center md:text-center"
                onChord={(_chord, _anchor, item) =>
                  onLine(sectionIndex, lineIndex, item)
                }
              />
            )}
          </div>
        );
      })}
    </Fragment>
  ));
});

/**
 * The whole song: the current line stays at a third of the height and glides on in tempo. A tap
 * on a line, chord or beat plays from there; on pause the text can be dragged to look around.
 */
export function TextView({
  doc,
  lines,
  time,
  current,
  mode,
  sound,
  paused,
  onLine,
  onBeat,
  onPause,
}: {
  doc: SongDoc;
  lines: ZenLine[];
  time: number;
  current: Cell;
  mode: ZenModeId;
  sound: SongSound;
  paused: boolean;
  onLine: OnLine;
  onBeat: OnBeat;
  /** A tap beside the lines while the song plays. */
  onPause: () => void;
}) {
  const t = useTranslations("zen");
  const still = useReducedMotion();
  const position = zenPosition(lines, time);
  const line = lines[position.index];
  const nextLine = lines[position.index + 1];
  const { source, written } = current;

  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // The empty run-out below the last row: its top is where the rows end.
  const runOut = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const [offset, setOffset] = useState(0);
  const [nudge, setNudge] = useState(0);
  const drag = useRef<{
    y: number;
    from: number;
    moved: boolean;
    captured: boolean;
  } | null>(null);
  const dragged = useRef(false);

  // The text goes back to the place it plays from: on start and after a jump on pause.
  useEffect(() => {
    setNudge(0);
    drag.current = null;
  }, [paused, current]);

  // Bumped whenever the viewport or the text changes size while the clock may be standing still
  // (a view switch re-lays the chord rows and adds/removes the strip, the strip's shapes open,
  // the pause settings go away), so the effect below re-places the line.
  const [layout, setLayout] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(() => setLayout((n) => n + 1));
    for (const element of [viewport.current, content.current]) {
      if (element) {
        observer.observe(element);
      }
    }
    return () => observer.disconnect();
  }, []);

  // `mode` and `layout` change the rows' measured positions
  useLayoutEffect(() => {
    const height = viewport.current?.clientHeight ?? 0;
    const element = (at?: ZenLine) =>
      at ? rows.current.get(`${at.section}:${at.line}`) : undefined;
    const currentElement = element(line);
    let from = currentElement?.offsetTop ?? 0;
    let to = element(nextLine)?.offsetTop ?? from;
    let progress = position.progress;

    // Inside a multi-row tab block, glide row to row within the active beat's own row (by its
    // share of the block, in quarter notes) instead of the whole line's progress, which would
    // otherwise jump by a row's height the moment the highlighted row changes.
    if (currentElement && source.kind === "tab" && written) {
      const rowElements = Array.from(
        currentElement.querySelectorAll<HTMLElement>("[data-row-start-beat]"),
      );
      if (rowElements.length > 0) {
        const { block } = source;
        const glide = zenRowGlide(
          rowElements.map((row) => Number(row.dataset.rowStartBeat)),
          tabBeatQuarters(block, block.bars.length),
          tabBeatQuarters(block, written.bar, written.beat),
        );
        from = rowElements[glide.index]?.offsetTop ?? from;
        to = rowElements[glide.index + 1]?.offsetTop ?? to;
        progress = glide.progress;
      }
    }
    const glide = still ? 0 : zenOffset(progress);
    setOffset(height * ANCHOR - (from + (to - from) * glide));
  }, [line, nextLine, source, written, position.progress, still, mode, layout]);

  // `position` is a fresh object every frame: memo the strip on the values that actually
  // change it, so it is not rebuilt on every tick (and the memo'd ZenStrip skips those renders).
  const { index: playingIndex, chord: playingChord } = position;
  const strip = useMemo(
    () =>
      sectionStrip(doc, lines, {
        index: playingIndex,
        chord: playingChord,
        progress: 0,
        done: false,
      }),
    [doc, lines, playingIndex, playingChord],
  );

  const clamp = (value: number) => {
    const height = viewport.current?.clientHeight ?? 0;
    // Up to the bottom of the last row, not the content's full height: that includes the
    // run-out, and a drag clamped to it could leave nothing but empty run-out on screen.
    const length = runOut.current?.offsetTop ?? 0;
    return clampNudge(offset, value, height, length);
  };

  return (
    <>
      {mode === "strip" && <ZenStrip strip={strip} sound={sound} />}
      <div
        ref={viewport}
        className={cn(
          "relative min-h-0 flex-1 overflow-hidden [mask-image:linear-gradient(transparent,black_1.5rem,black_calc(100%-1.5rem),transparent)]",
          paused && "touch-none select-none",
        )}
        onWheel={(event) =>
          paused && setNudge((value) => clamp(value - event.deltaY))
        }
        onPointerDown={(event) => {
          // A touch drag that ends without a click never reaches onClickCapture to clear this,
          // so each new press starts clean — otherwise it would swallow the next tap.
          dragged.current = false;
          // A non-primary mouse button (right-click, middle-click) does not start a drag.
          if (paused && (event.pointerType !== "mouse" || event.button === 0)) {
            drag.current = {
              y: event.clientY,
              from: nudge,
              moved: false,
              captured: false,
            };
          }
        }}
        onPointerMove={(event) => {
          if (!paused) {
            // Resuming/starting can leave the pointer still down; stop reacting to its moves
            // immediately instead of waiting for a pointerup that may land outside the viewport.
            drag.current = null;
            return;
          }
          const start = drag.current;
          if (!start) {
            return;
          }
          const dy = event.clientY - start.y;
          if (Math.abs(dy) > DRAG_THRESHOLD_PX) {
            start.moved = true;
            if (!start.captured) {
              // Captured only once the drag is real, so a plain tap on a row/chord still
              // dispatches its click to that element rather than being retargeted here.
              event.currentTarget.setPointerCapture(event.pointerId);
              start.captured = true;
            }
          }
          if (start.moved) {
            setNudge(clamp(start.from + dy));
          }
        }}
        onPointerUp={(event) => {
          dragged.current = drag.current?.moved ?? false;
          if (drag.current?.captured) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          drag.current = null;
        }}
        onPointerCancel={(event) => {
          if (drag.current?.captured) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          drag.current = null;
        }}
        onClickCapture={(event) => {
          // A drag that ends over a line or a chord is not a tap.
          if (dragged.current) {
            dragged.current = false;
            event.stopPropagation();
            event.preventDefault();
          }
        }}
      >
        {!paused && (
          <button
            type="button"
            aria-label={t("pause")}
            className="absolute inset-0 cursor-default"
            onClick={onPause}
          />
        )}
        <div
          ref={content}
          className="pointer-events-none absolute inset-x-0 top-0 px-6 will-change-transform"
          style={{ transform: `translateY(${offset + nudge}px)` }}
        >
          <Rows
            doc={doc}
            current={current}
            mode={mode}
            rows={rows}
            onLine={onLine}
            onBeat={onBeat}
          />
          <div ref={runOut} className="h-[70vh]" />
        </div>
      </div>
    </>
  );
}
