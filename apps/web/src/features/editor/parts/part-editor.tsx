"use client";

import { useTranslations } from "next-intl";
import {
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import type { SongPlayer } from "@/features/player/engine";

import type { NotePreview } from "../play/note-preview";
import { isTyping, partKey } from "./keys";
import type { EditPart } from "./part";
import { PartDock } from "./part-dock";
import { type BarHead, PartGrid } from "./part-grid";
import { DRUM_LANES, drumLanes, usedDrums } from "./staff-geometry";
import { type BarAction, usePartEditing } from "./use-part-editing";

const DRUM_KEYS: Record<
  number,
  "bd" | "sn" | "hh" | "oh" | "rim" | "cr" | "rd" | "t1" | "t2" | "t3"
> = {
  36: "bd",
  37: "rim",
  38: "sn",
  42: "hh",
  43: "t3",
  46: "oh",
  47: "t2",
  49: "cr",
  50: "t1",
  51: "rd",
};

/** One part: its bars, and the tools for the note under the cursor. */
export function PartEditor({
  part,
  count,
  start,
  heads,
  compact,
  player,
  preview,
  jump,
  onPart,
  onBars,
  onPlace,
  onRefuse,
}: {
  part: EditPart;
  count: number;
  start: number;
  heads: readonly BarHead[];
  compact: boolean;
  player: SongPlayer;
  preview: NotePreview;
  /** Puts the cursor into a bar. */
  jump: Ref<(bar: number) => void>;
  onPart: (part: EditPart, merge?: string) => void;
  onBars: (action: BarAction, first: number, last: number) => number | null;
  onPlace: (from: number, to: number | null) => void;
  onRefuse: () => void;
}) {
  const t = useTranslations("editor.part");
  const editing = usePartEditing({
    part,
    count,
    start,
    preview,
    silent: () => player.getState().playing,
    onPart,
    onBars,
    onPlace,
    onRefuse,
  });

  useImperativeHandle(jump, () => editing.openBar);

  const latest = useRef(editing);
  useEffect(() => {
    latest.current = editing;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTyping(event.target)) {
        return;
      }
      const { typeDigit, act, notation } = latest.current;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      if (plain && /^\d$/.test(event.key)) {
        event.preventDefault();
        if (notation === "frets") {
          typeDigit(Number(event.key), event.timeStamp);
        }
        return;
      }
      const command = partKey(event);
      if (command) {
        event.preventDefault();
        act(command);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const drumName = useMemo(
    () => (midi: number) => {
      const key = DRUM_KEYS[midi];
      return key ? t(`drums.${key}`) : String(midi);
    },
    [t],
  );
  // A line stays when its last hit is gone, or the grid would jump under the pointer.
  const [opened, setOpened] = useState(() => usedDrums(part));
  const drums = useMemo(
    () => drumLanes([...opened, ...usedDrums(part)]),
    [opened, part],
  );
  const { cursor, notes } = editing;
  const own = notes[0];
  return (
    <>
      <PartGrid
        part={part}
        count={count}
        heads={heads}
        cursor={cursor}
        selection={editing.selection}
        step={editing.ticks}
        compact={compact}
        drums={drums}
        drumName={drumName}
        player={player}
        drag={editing.drag}
        selectedNote={editing.selectedNote}
        onPoint={editing.onPoint}
        onDrag={editing.onDrag}
        onDrop={editing.onDrop}
      />
      <p className="sr-only" aria-live="polite" data-testid="cursor-text">
        {t("cursor", {
          bar: cursor.bar + 1,
          beat: Math.floor(cursor.tick / 480) + 1,
          voice: cursor.voice,
          note: own ? String(own.pitch ?? own.fret) : "–",
        })}
      </p>
      <div className="border-border border-t bg-surface px-3 pt-1.5 md:px-8">
        <PartDock
          editing={editing}
          compact={compact}
          onAllDrums={
            editing.notation === "drums" && drums.length < DRUM_LANES.length
              ? () => setOpened([...DRUM_LANES])
              : null
          }
          drumPads={[36, 38, 42, 46, ...DRUM_LANES]
            .filter((midi, i, all) => all.indexOf(midi) === i)
            .map((midi) => ({ midi, name: drumName(midi) }))}
        />
      </div>
    </>
  );
}
