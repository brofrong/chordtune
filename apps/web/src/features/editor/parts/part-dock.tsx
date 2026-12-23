"use client";

import type { TabDuration } from "@chordtune/chord-sheet";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CopyPlus,
  Delete,
  Ellipsis,
  Plus,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { ToolButton, ToolGap } from "../tool-button";
import { type Effect, hasEffect } from "./edit";
import type { PartCommand, PartEditing } from "./use-part-editing";

const DURATIONS: readonly TabDuration[] = [1, 2, 4, 8, 16, 32];

function NoteIcon({ duration }: { duration: TabDuration }) {
  const flags = Math.max(0, Math.log2(duration / 4));
  return (
    <svg viewBox="0 0 16 18" aria-hidden>
      <ellipse
        cx={5.5}
        cy={14.5}
        rx={3.6}
        ry={2.6}
        transform="rotate(-20 5.5 14.5)"
        className={cn(
          "stroke-[1.6] stroke-current",
          duration >= 4 ? "fill-current" : "fill-none",
        )}
      />
      {duration > 1 && (
        <path
          d="M 8.8 13.6 V 2"
          className="fill-none stroke-[1.6] stroke-current"
        />
      )}
      {Array.from({ length: flags }, (_, i) => (
        <path
          // oxlint-disable-next-line react/no-array-index-key
          key={i}
          d={`M 8.8 ${2 + i * 3.4} q 1 3 4.6 4.6`}
          className="fill-none stroke-[1.6] stroke-current"
        />
      ))}
    </svg>
  );
}

const EFFECTS: { effect: Effect; sign: string; hint: string }[] = [
  { effect: "hammer", sign: "H", hint: "H" },
  { effect: "slide", sign: "⁄", hint: "S" },
  { effect: "bend", sign: "↑", hint: "B" },
  { effect: "vibrato", sign: "∿", hint: "V" },
  { effect: "palmMute", sign: "PM", hint: "P" },
  { effect: "dead", sign: "×", hint: "X" },
];

/** Tools of a part: what is written next, what is under the cursor and the bar itself. */
export function PartDock({
  editing,
  compact,
  drumPads,
  onAllDrums,
}: {
  editing: PartEditing;
  compact: boolean;
  drumPads: { midi: number; name: string }[];
  /** Opens the lines of the drums that are not played yet. */
  onAllDrums: (() => void) | null;
}) {
  const t = useTranslations("editor.part");
  const { act, tool, notes, notation, selection } = editing;
  const frets = notation === "frets";
  const has = notes.length > 0;
  const does = (command: PartCommand) => () => act(command);

  const shift = (
    <>
      {!compact && <ToolGap />}
      <ToolButton
        label={t("earlier")}
        hint="Alt ←"
        disabled={!has}
        onClick={does({ type: "shift", by: -1 })}
      >
        <ChevronsLeft />
      </ToolButton>
      <ToolButton
        label={t("later")}
        hint="Alt →"
        disabled={!has}
        onClick={does({ type: "shift", by: 1 })}
      >
        <ChevronsRight />
      </ToolButton>
    </>
  );
  const strip = (
    <div className="-mx-3 flex items-center gap-0.5 overflow-x-auto px-3 [scrollbar-width:none] md:mx-0 md:flex-wrap md:justify-center md:px-0">
      {compact && (
        <>
          <ToolButton
            label={t("previous")}
            onClick={does({ type: "move", by: -1 })}
          >
            <ChevronLeft />
          </ToolButton>
          <ToolButton label={t("next")} onClick={does({ type: "move", by: 1 })}>
            <ChevronRight />
          </ToolButton>
          <ToolGap />
          {shift}
          <ToolGap />
        </>
      )}
      {DURATIONS.map((duration) => (
        <ToolButton
          key={duration}
          label={t("duration", { duration })}
          hint="+ −"
          active={tool.duration === duration}
          onClick={does({ type: "duration", duration })}
        >
          <NoteIcon duration={duration} />
        </ToolButton>
      ))}
      <ToolButton
        label={t("dot")}
        hint="."
        active={tool.dotted}
        onClick={does({ type: "dot" })}
      >
        <span className="font-bold text-lg leading-none">♩.</span>
      </ToolButton>
      <ToolButton
        label={t("triplet")}
        hint="/"
        active={tool.triplet}
        onClick={does({ type: "triplet" })}
      >
        3
      </ToolButton>
      {notation !== "drums" && (
        <>
          <ToolGap />
          <ToolButton label={t("tie")} hint="T" onClick={does({ type: "tie" })}>
            <svg viewBox="0 0 18 18" aria-hidden>
              <path
                d="M 2 7 Q 9 15 16 7"
                className="fill-none stroke-2 stroke-current"
              />
            </svg>
          </ToolButton>
        </>
      )}
      {frets &&
        EFFECTS.map(({ effect, sign, hint }) => (
          <ToolButton
            key={effect}
            label={t(`effects.${effect}`)}
            hint={hint}
            disabled={!has}
            active={has && notes.every((note) => hasEffect(note, effect))}
            onClick={does({ type: "effect", effect })}
          >
            <span className="font-semibold">{sign}</span>
          </ToolButton>
        ))}
      {!compact && shift}
      <ToolGap />
      <ToolButton
        label={t("insertBar")}
        hint="Insert"
        onClick={does({ type: "bars", action: "insert" })}
      >
        <Plus />
      </ToolButton>
      <ToolButton
        label={t("duplicateBar")}
        onClick={does({ type: "bars", action: "duplicate" })}
      >
        <CopyPlus />
      </ToolButton>
      <ToolButton
        label={t("deleteBar")}
        hint="Shift Delete"
        onClick={does({ type: "bars", action: "delete" })}
      >
        <Trash2 />
      </ToolButton>
      {onAllDrums && !compact && (
        <ToolButton label={t("allDrums")} onClick={onAllDrums}>
          {t("allDrums")}
        </ToolButton>
      )}
      <More editing={editing} compact={compact} />
    </div>
  );
  if (!compact) {
    return strip;
  }
  return (
    <div className="flex flex-col gap-1.5">
      {strip}
      {frets && <FretPad editing={editing} />}
      {notation === "drums" && (
        <div className="grid grid-cols-5 gap-1.5">
          {drumPads.map(({ midi, name }) => (
            <button
              key={midi}
              type="button"
              aria-pressed={notes.some((note) => note.pitch === midi)}
              onClick={does({ type: "hit", voice: midi })}
              className="h-11 min-w-0 truncate rounded-xl bg-surface-2 px-1 font-medium text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-primary active:text-primary-foreground"
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {notation === "pitches" && (
        <div className="grid grid-cols-4 gap-1.5">
          <PadKey
            label={t("pitchUp")}
            onPress={does({ type: "voice", by: -1 })}
          >
            <ArrowUp className="size-5" />
          </PadKey>
          <PadKey
            label={t("pitchDown")}
            onPress={does({ type: "voice", by: 1 })}
          >
            <ArrowDown className="size-5" />
          </PadKey>
          <PadKey label={t("addNote")} onPress={does({ type: "hit" })}>
            <Plus className="size-5" />
          </PadKey>
          <PadKey label={t("delete")} onPress={does({ type: "delete" })}>
            <Delete className="size-5" />
          </PadKey>
        </div>
      )}
      {selection && (
        <span className="sr-only" aria-live="polite">
          {t("selected")}
        </span>
      )}
    </div>
  );
}

function PadKey({
  label,
  onPress,
  active,
  quiet,
  children,
}: {
  label: string;
  onPress: () => void;
  active?: boolean;
  quiet?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onPress}
      className={cn(
        "flex h-11 items-center justify-center rounded-xl bg-surface-2 font-mono font-semibold text-base outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-primary active:text-primary-foreground",
        quiet && "bg-transparent text-muted-foreground",
        active && "bg-primary text-primary-foreground",
      )}
    >
      {children}
    </button>
  );
}

const PAD = 12;

function FretPad({ editing }: { editing: PartEditing }) {
  const t = useTranslations("editor.part");
  const [high, setHigh] = useState(false);
  const base = high ? PAD : 0;
  const own = editing.selection ? undefined : editing.notes[0];
  const key = (fret: number) => (
    <PadKey
      key={fret}
      label={t("fret", { fret })}
      active={editing.notes.length === 1 && own?.fret === fret}
      onPress={() => editing.act({ type: "fret", fret })}
    >
      {fret}
    </PadKey>
  );
  const first = base + (high ? 1 : 0);
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {Array.from({ length: 6 }, (_, i) => key(first + i))}
      <PadKey
        label={t("delete")}
        onPress={() => editing.act({ type: "delete" })}
      >
        <Delete className="size-5" />
      </PadKey>
      {Array.from({ length: 6 }, (_, i) => key(first + 6 + i))}
      <PadKey
        label={t("moreFrets")}
        active={high}
        quiet
        onPress={() => setHigh(!high)}
      >
        <span className="text-sm">{high ? "0–11" : "12+"}</span>
      </PadKey>
    </div>
  );
}

/** What is needed now and then, in words. */
function More({
  editing,
  compact,
}: {
  editing: PartEditing;
  compact: boolean;
}) {
  const t = useTranslations("editor.part");
  const [open, setOpen] = useState(false);
  const { act, notation, notes, extending } = editing;
  const has = notes.length > 0;
  const item = (
    label: string,
    command: PartCommand,
    hint?: string,
    { disabled = false, keep = false } = {},
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        act(command);
        if (!keep) {
          setOpen(false);
        }
      }}
      className="flex min-h-10 items-center justify-between gap-6 rounded-xl px-3 text-left outline-none hover:bg-surface-2 focus-visible:bg-surface-2 disabled:opacity-40 md:min-h-9"
    >
      {label}
      {hint && !compact && (
        <kbd className="font-sans text-muted-foreground text-xs">{hint}</kbd>
      )}
    </button>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <ToolButton label={t("more")} active={extending}>
            <Ellipsis />
          </ToolButton>
        }
      />
      <PopoverContent side="top" align="end" className="w-72 gap-0 p-1.5">
        {item(t("copy"), { type: "copy" }, "Ctrl C")}
        {item(t("cut"), { type: "cut" }, "Ctrl X", { disabled: !has })}
        {item(t("paste"), { type: "paste" }, "Ctrl V")}
        {item(t("again"), { type: "again" }, "Ctrl D")}
        {item(t("selectBar"), { type: "selectBar" }, "Ctrl A")}
        {compact &&
          item(t(extending ? "selectEnd" : "select"), { type: "select" })}
        <hr className="my-1 border-border" />
        {notation === "frets" &&
          item(t("stringUp"), { type: "string", by: 1 }, "Alt ↑", {
            disabled: !has,
            keep: true,
          })}
        {notation === "frets" &&
          item(t("stringDown"), { type: "string", by: -1 }, "Alt ↓", {
            disabled: !has,
            keep: true,
          })}
        {notation !== "drums" &&
          item(t("pitchUp"), { type: "pitch", by: 1 }, "Shift ↑", {
            disabled: !has,
            keep: true,
          })}
        {notation !== "drums" &&
          item(t("pitchDown"), { type: "pitch", by: -1 }, "Shift ↓", {
            disabled: !has,
            keep: true,
          })}
        {notation === "frets" &&
          item(
            t("effects.letRing"),
            { type: "effect", effect: "letRing" },
            "L",
            {
              disabled: !has,
            },
          )}
        {notation !== "drums" && <hr className="my-1 border-border" />}
        {item(t("insertBefore"), { type: "bars", action: "insertBefore" })}
        {item(t("splitBar"), { type: "bars", action: "split" })}
        {item(t("mergeBar"), { type: "bars", action: "merge" })}
      </PopoverContent>
    </Popover>
  );
}
