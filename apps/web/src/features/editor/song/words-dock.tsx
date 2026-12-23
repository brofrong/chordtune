"use client";

import { parseChord } from "@chordtune/chord-sheet";
import {
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  CornerDownLeft,
  Ellipsis,
  Heading,
  Merge,
  Minus,
  Pencil,
  Plus,
  Scissors,
  TextSelect,
  Trash2,
  WrapText,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type RefObject, useState } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { ToolButton, ToolGap } from "../tool-button";
import { menuItem } from "./section-menu";

export type WordsCommand =
  | "earlier"
  | "later"
  | "remove"
  | "voicing"
  | "words"
  | "insert"
  | "duplicate"
  | "delete"
  | "select"
  | "split"
  | "merge"
  | "break"
  | "join"
  | "section"
  | "barEarlier"
  | "barLater"
  | "repeatMore"
  | "repeatLess";

/** Chords to put with one tap, then what can be done with the chord and with the bar. */
export function WordsDock({
  used,
  fitting,
  current,
  chosen,
  repeat,
  compact,
  inputRef,
  onChord,
  onCommand,
}: {
  used: readonly string[];
  fitting: readonly string[];
  /** The chosen chord. */
  current: string | null;
  /** A sign or a chord is chosen, not an empty place. */
  chosen: "chord" | "sign" | null;
  repeat: number;
  compact: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onChord: (chord: string) => void;
  onCommand: (command: WordsCommand) => void;
}) {
  const t = useTranslations("editor.song");
  const [more, setMore] = useState(false);
  const [bad, setBad] = useState(false);
  const button = (
    command: WordsCommand,
    icon: React.ReactNode,
    hint?: string,
    disabled = false,
  ) => (
    <ToolButton
      label={t(command)}
      hint={hint}
      disabled={disabled}
      onClick={() => onCommand(command)}
    >
      {icon}
    </ToolButton>
  );
  const item = (command: WordsCommand, icon: React.ReactNode) => (
    <button
      type="button"
      className={menuItem}
      onClick={() => {
        setMore(false);
        onCommand(command);
      }}
    >
      {icon}
      {t(command)}
    </button>
  );
  const chip = (chord: string, index: number | null, quiet: boolean) => (
    <button
      key={chord}
      type="button"
      aria-pressed={chord === current}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onChord(chord)}
      className={cn(
        "relative flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 px-2.5 font-semibold text-chord outline-none transition-colors hover:bg-surface-2/70 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground md:h-9 md:min-w-10",
        quiet && "bg-transparent text-muted-foreground",
      )}
    >
      {chord}
      {index !== null && index < 9 && !compact && (
        <span className="ml-1.5 font-normal text-[10px] opacity-60">
          {index + 1}
        </span>
      )}
    </button>
  );
  return (
    <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between md:gap-4">
      <div className="-mx-3 flex min-w-0 items-center gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] md:mx-0 md:px-0">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const input = inputRef.current;
            const chord = input?.value.trim() ?? "";
            if (!input || !parseChord(chord)) {
              setBad(true);
              return;
            }
            onChord(chord);
            input.value = "";
            input.blur();
          }}
        >
          <input
            ref={inputRef}
            aria-label={t("chordInput")}
            aria-invalid={bad}
            placeholder={t("chordInput")}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            maxLength={24}
            onChange={() => setBad(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.currentTarget.value = "";
                event.currentTarget.blur();
              }
            }}
            className="h-11 w-22 rounded-xl border border-input bg-transparent px-2.5 font-semibold text-base outline-none placeholder:font-normal placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive aria-invalid:text-destructive md:h-9 md:text-sm"
          />
        </form>
        {used.map((chord, i) => chip(chord, i, false))}
        {fitting.map((chord, i) => chip(chord, used.length + i, true))}
      </div>
      <div className="-mx-1 flex shrink-0 items-center gap-0.5">
        {chosen && (
          <>
            {button("earlier", <ChevronLeft />, "Alt ←")}
            {button("later", <ChevronRight />, "Alt →")}
            {chosen === "chord" &&
              button(
                "voicing",
                <svg viewBox="0 0 18 18" aria-hidden>
                  <path
                    d="M3 2.5h12M3 6.5h12M3 10.5h12M3 14.5h12M3 2.5v13M9 2.5v13M15 2.5v13"
                    className="fill-none stroke-current stroke-[1.2]"
                  />
                  <circle cx={9} cy={8.5} r={2.4} className="fill-current" />
                </svg>,
              )}
            {button("remove", <X />, "Delete")}
            <ToolGap />
          </>
        )}
        {button("words", <Pencil />, "Enter")}
        {button("insert", <Plus />, "Insert")}
        {button("duplicate", <CopyPlus />, "Ctrl D")}
        {button("delete", <Trash2 />, "Shift Delete")}
        <Popover open={more} onOpenChange={setMore}>
          <PopoverTrigger
            render={
              <ToolButton label={t("more")}>
                <Ellipsis />
              </ToolButton>
            }
          />
          <PopoverContent side="top" align="end" className="w-72 gap-0.5 p-1.5">
            <div className="flex items-center justify-between pl-3">
              {t("repeat")}
              <span className="flex items-center">
                <ToolButton
                  label={t("repeatLess")}
                  disabled={repeat <= 1}
                  onClick={() => onCommand("repeatLess")}
                >
                  <Minus />
                </ToolButton>
                <span className="w-7 text-center font-semibold tabular-nums">
                  {repeat > 1 ? `×${repeat}` : "–"}
                </span>
                <ToolButton
                  label={t("repeatMore")}
                  disabled={repeat >= 16}
                  onClick={() => onCommand("repeatMore")}
                >
                  <Plus />
                </ToolButton>
              </span>
            </div>
            <div className="flex items-center justify-between pl-3">
              {t("barStart")}
              <span className="flex items-center">
                {button("barEarlier", <ChevronLeft />, "[")}
                {button("barLater", <ChevronRight />, "]")}
              </span>
            </div>
            {item("select", <TextSelect />)}
            {item("split", <Scissors />)}
            {item("merge", <Merge />)}
            {item("break", <CornerDownLeft />)}
            {item("join", <WrapText />)}
            {item("section", <Heading />)}
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
