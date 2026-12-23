"use client";

import { useTranslations } from "next-intl";
import { memo } from "react";

import { ChordDiagram } from "@/features/chords/chord-diagram";
import { cn } from "@/lib/utils";

import { attacks, type Cell, type PositionNote } from "./breakdown";

type T = ReturnType<typeof useTranslations<"zen">>;

/** The fret as a musician says it: «Открытая», «2-й лад», «Глушение». */
export function fretName(t: T, note: PositionNote) {
  if (note.unreachable) {
    return t("unavailable");
  }
  if (note.fret === "x") {
    return t("dead");
  }
  return note.fret === 0 ? t("open") : t("fret", { fret: note.fret });
}

/** The words of a cue for a column whose strings are known. */
export function cueText(t: T, cell: Cell): { title: string; info: string } {
  const notes = attacks(cell);
  const [note] = notes;
  if (!note) {
    return {
      title: cell.notes.some((n) => n.unreachable)
        ? t("unavailable")
        : cell.notes.length > 0
          ? t("hold")
          : t("rest"),
      info: "",
    };
  }
  if (notes.length > 1) {
    return {
      title: t("together"),
      info: notes
        .map((n) => `${n.string}/${n.fret === "x" ? "×" : n.fret}`)
        .join(" · "),
    };
  }
  const pitch =
    note.midi === null ? null : t("pitches").split(" ")[note.midi % 12];
  return {
    title: t("string", { string: note.string }),
    info: [fretName(t, note), pitch].filter(Boolean).join(" · "),
  };
}

/** The neck for a cue: the chord's shape, or just the struck positions of a melody. */
function cueShape(cell: Cell) {
  const notes = attacks(cell);
  if (notes.length === 0) {
    return null;
  }
  return (
    cell.shape ??
    Array.from({ length: 6 }, (_, index) => {
      const fret = notes.find((note) => note.string === 6 - index)?.fret;
      return typeof fret === "number" ? fret : null;
    })
  );
}

/** Big enough to read over the guitar, small enough to stay beside its diagram at 320 px. */
function titleSize(
  title: string,
  { chord, harmony, next }: { chord: boolean; harmony: boolean; next: boolean },
): string {
  if (!chord) {
    return "whitespace-nowrap text-[4.3cqw] @max-[500px]:text-[5cqw] @max-[355px]:text-[4.7cqw] low:text-xl";
  }
  if (title.length > 5) {
    return "break-words text-[4.4cqw] @max-[500px]:text-[4.8cqw] low:text-2xl";
  }
  if (title.length > 3 || !harmony) {
    return "whitespace-nowrap text-[6cqw] @max-[500px]:text-[6.4cqw] low:text-3xl";
  }
  return cn(
    "whitespace-nowrap text-[8.4cqw] low:text-4xl",
    !next && "text-[9.6cqw] low:text-4xl",
  );
}

/**
 * «Сейчас» or «Дальше»: the string, fret and pitch with a small neck — or, for a strummed chord
 * and in the chords view (`harmony`), the chord with its shape. No `cell` is the end of the song.
 */
export const Cue = memo(function Cue({
  cell,
  next = false,
  harmony = false,
  section,
}: {
  cell?: Cell;
  next?: boolean;
  harmony?: boolean;
  /** Set when the cue is in another section, to name it. */
  section?: string | null;
}) {
  const t = useTranslations("zen");
  const detailed = cell?.detail && !harmony;
  const { title, info } =
    cell && detailed
      ? cueText(t, cell)
      : { title: cell?.chord ?? (cell ? t("tab") : ""), info: "" };
  const shape = cell && (detailed ? cueShape(cell) : cell.shape);
  const note = [info, section].filter(Boolean).join(" · ");
  const chord = !detailed && cell?.chord;

  return (
    <div
      className={cn(
        "flex min-w-0 items-center justify-between gap-1",
        next
          ? cn(
              "border-border border-l pl-5 text-[#dce5df] [--chord:#dce5df] @max-[500px]:pl-2.5",
              !harmony && "low:border-t low:border-l-0 low:pt-2 low:pl-0",
            )
          : "text-chord",
      )}
    >
      <div className="min-w-0">
        <span
          className={cn(
            "font-semibold text-[11px] uppercase tracking-[0.1em] @max-[500px]:text-[10px]",
            next && "text-[#b7c5be]",
          )}
        >
          {!cell ? t("final") : next ? t("next") : t("now")}
        </span>
        {title && (
          <strong
            className={cn(
              "block font-semibold tracking-[-0.04em]",
              // Sizes first: a text size resets the line height.
              titleSize(title, { chord: Boolean(chord), harmony, next }),
              "mt-1 leading-[1.12]",
            )}
          >
            {title}
          </strong>
        )}
        {note && (
          <small className="mt-0.5 block text-[#c0cec8] text-sm @max-[500px]:text-xs">
            {note}
          </small>
        )}
      </div>
      {shape && (
        <ChordDiagram
          frets={shape}
          melody={Boolean(cell.tab)}
          highlighted={
            detailed ? attacks(cell).map((n) => n.string) : undefined
          }
          className="h-auto w-[clamp(2.875rem,16cqw,6.875rem)] shrink-0 low:w-16"
        />
      )}
    </div>
  );
});
