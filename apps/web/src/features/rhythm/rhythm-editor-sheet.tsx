"use client";

import {
  MAX_STEPS,
  type Rhythm,
  type Step,
  type StringRef,
  type Stroke,
  strumSymbols,
  type TimeSignature,
} from "@chordtune/chord-sheet";
import { Play, Square, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { DEFAULT_PREVIEW_CHORD, patternPlayback } from "./playback";
import type { StrumPlayerControls } from "./use-strum-player";

const STROKE_CYCLE: (Stroke | null)[] = ["D", "U", "d", "u", "x", null];
const STEP_COUNTS = [3, 4, 6, 8, 12, 16] as const;
const TIMES: TimeSignature[] = ["4/4", "3/4", "6/8"];
// Tab order: high string on top, the bass references at the bottom.
const PICK_ROWS: StringRef[] = [1, 2, 3, 4, 5, 6, "B'", "B"];
const PREVIEW_ID = "rhythm-preview";
/** Felt beats in a bar: 6/8 is counted in two. */
const BEATS: Record<TimeSignature, number> = { "4/4": 4, "3/4": 3, "6/8": 2 };
/** Every step stays on screen: a long bar wraps into even rows on a phone. */
const STRUM_COLUMNS: Record<number, string> = {
  3: "grid-cols-3",
  4: "grid-cols-4",
  6: "grid-cols-6",
  8: "grid-cols-4 min-[360px]:grid-cols-8",
  12: "grid-cols-6 sm:grid-cols-12",
  16: "grid-cols-4 min-[360px]:grid-cols-8 md:grid-cols-16",
};

function resize(steps: Step[], count: number): Step[] {
  return Array.from({ length: count }, (_, i) => steps[i] ?? null);
}

function nextStroke(step: Step): Step {
  const index = STROKE_CYCLE.indexOf(step?.stroke ?? null);
  const stroke = STROKE_CYCLE[(index + 1) % STROKE_CYCLE.length] ?? null;
  return stroke ? { stroke, ...(step?.accent ? { accent: true } : {}) } : null;
}

function togglePickString(step: Step, ref: StringRef): Step {
  const strings = step?.strings ?? [];
  const next = strings.includes(ref)
    ? strings.filter((s) => s !== ref)
    : [...strings, ref];
  return next.length > 0
    ? { strings: next, ...(step?.accent ? { accent: true } : {}) }
    : null;
}

function toggleAccent(step: Step): Step {
  if (!step) {
    return null;
  }
  const { accent, ...rest } = step;
  return accent ? rest : { ...rest, accent: true };
}

export function RhythmEditorSheet({
  rhythm,
  chords,
  bpm,
  player,
  onSave,
  onDelete,
  onClose,
}: {
  rhythm: Rhythm | null;
  chords: string[];
  bpm: number;
  player: StrumPlayerControls;
  onSave: (rhythm: Rhythm) => void;
  onDelete?: (key: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("rhythm");
  const [draft, setDraft] = useState<Rhythm | null>(rhythm);
  const [chord, setChord] = useState(chords[0] ?? DEFAULT_PREVIEW_CHORD);
  const previewing = player.playing === PREVIEW_ID;

  useEffect(() => setDraft(rhythm), [rhythm]);

  // Restart the loop when the pattern or the chord changes while it is playing.
  const playedKey = useRef("");
  const { play } = player;
  useEffect(() => {
    const key = JSON.stringify([draft, chord, bpm]);
    if (previewing && draft && key !== playedKey.current) {
      playedKey.current = key;
      const { notes, loopSec } = patternPlayback(draft, chord, { bpm });
      void play(PREVIEW_ID, notes, { loopSec });
    }
  }, [draft, chord, bpm, previewing, play]);

  const close = () => {
    if (previewing) {
      player.stop();
    }
    onClose();
  };

  const update = (patch: Partial<Rhythm>) =>
    setDraft((current) => current && { ...current, ...patch });
  const setStep = (index: number, step: Step) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          steps: current.steps.map((s, i) => (i === index ? step : s)),
        },
    );

  const loopSec = draft ? patternPlayback(draft, chord, { bpm }).loopSec : 1;
  const activeStep =
    previewing && draft
      ? Math.floor(((player.position % loopSec) / loopSec) * draft.steps.length)
      : null;
  const previewChords = [...new Set([...chords, DEFAULT_PREVIEW_CHORD])];

  return (
    <Sheet open={draft !== null} onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90dvh] max-w-3xl overflow-y-auto"
      >
        {draft && (
          <div className="flex flex-col gap-5 p-4 pt-0 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-6">
            <SheetHeader className="px-0 pb-0">
              <SheetTitle>{t("editorTitle", { key: draft.key })}</SheetTitle>
            </SheetHeader>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2 flex flex-col gap-1.5">
                <Label htmlFor="rhythm-name">{t("name")}</Label>
                <Input
                  id="rhythm-name"
                  value={draft.name}
                  maxLength={60}
                  onChange={(event) => update({ name: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>{t("time")}</Label>
                <Select
                  value={draft.time}
                  onValueChange={(time) =>
                    time && update({ time: time as TimeSignature })
                  }
                  items={TIMES.map((time) => ({ value: time, label: time }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMES.map((time) => (
                      <SelectItem key={time} value={time}>
                        {time}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>{t("steps")}</Label>
                <Select
                  value={String(draft.steps.length)}
                  onValueChange={(count) =>
                    count &&
                    update({ steps: resize(draft.steps, Number(count)) })
                  }
                  items={STEP_COUNTS.map((count) => ({
                    value: String(count),
                    label: String(count),
                  }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STEP_COUNTS.map((count) => (
                      <SelectItem key={count} value={String(count)}>
                        {count}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Segmented
              label={t("kind")}
              options={[
                { id: "strum", label: t("strum") },
                { id: "pick", label: t("pick") },
              ]}
              value={draft.kind}
              onChange={(kind) => {
                if (kind !== draft.kind) {
                  update({ kind, steps: draft.steps.map(() => null) });
                }
              }}
              className="w-full"
            />

            <p className="text-muted-foreground text-sm">
              {draft.kind === "strum" ? t("strumHint") : t("pickHint")}
            </p>

            {draft.kind === "strum" ? (
              <StrumGrid
                rhythm={draft}
                activeStep={activeStep}
                onStep={setStep}
              />
            ) : (
              <PickGrid
                rhythm={draft}
                activeStep={activeStep}
                onStep={setStep}
              />
            )}

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex w-28 flex-col gap-1.5">
                <Label>{t("previewChord")}</Label>
                <Select
                  value={chord}
                  onValueChange={(value) => value && setChord(value)}
                  items={previewChords.map((value) => ({
                    value,
                    label: value,
                  }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {previewChords.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant="outline"
                className="h-11 flex-1 sm:flex-none"
                aria-label={t("play")}
                onClick={() => {
                  const { notes, loopSec: loop } = patternPlayback(
                    draft,
                    chord,
                    { bpm },
                  );
                  playedKey.current = JSON.stringify([draft, chord, bpm]);
                  player.toggle(PREVIEW_ID, notes, { loopSec: loop });
                }}
              >
                {previewing ? <Square /> : <Play />}
                {t("play")}
              </Button>
              <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
                {onDelete && (
                  <Button
                    variant="secondary"
                    aria-label={t("remove")}
                    className="size-12 px-0 text-destructive sm:size-11"
                    onClick={() => {
                      onDelete(draft.key);
                      close();
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
                <Button
                  className="h-12 flex-1 sm:h-11 sm:flex-none sm:px-6"
                  disabled={draft.steps.length > MAX_STEPS}
                  onClick={() => {
                    onSave({
                      ...draft,
                      name: draft.name.trim() || t(draft.kind),
                    });
                    close();
                  }}
                >
                  {t("done")}
                </Button>
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

type GridProps = {
  rhythm: Rhythm;
  activeStep: number | null;
  onStep: (index: number, step: Step) => void;
};

/** The number of the beat that starts at this step, when the steps divide into beats evenly. */
function beatStart(rhythm: Rhythm, index: number): number | null {
  const steps = rhythm.steps.length / BEATS[rhythm.time];
  return Number.isInteger(steps) && index % steps === 0
    ? index / steps + 1
    : null;
}

function StrumGrid({ rhythm, activeStep, onStep }: GridProps) {
  const t = useTranslations("rhythm");
  const symbols = strumSymbols(rhythm);
  return (
    <div
      className={cn(
        "grid gap-1",
        STRUM_COLUMNS[rhythm.steps.length] ?? STRUM_COLUMNS[8],
      )}
    >
      {rhythm.steps.map((step, index) => (
        // Index as key: steps are positional
        <div key={index} className="flex min-w-0 flex-col items-stretch">
          <BeatNumber
            beat={beatStart(rhythm, index)}
            active={activeStep === index}
          />
          <button
            type="button"
            onClick={() => onStep(index, nextStroke(step))}
            className={cn(
              "flex h-12 items-center justify-center rounded-xl border font-mono text-xl outline-none focus-visible:ring-3 focus-visible:ring-ring",
              step
                ? "border-input bg-surface-2 text-foreground"
                : "border-input border-dashed text-muted-foreground",
              step?.accent &&
                "border-chord bg-primary font-bold text-primary-foreground",
              activeStep === index &&
                "ring-2 ring-chord ring-offset-2 ring-offset-popover",
            )}
          >
            {symbols[index]}
          </button>
          <AccentDot
            active={Boolean(step?.accent)}
            disabled={!step}
            label={t("accent")}
            onClick={() => onStep(index, toggleAccent(step))}
          />
        </div>
      ))}
    </div>
  );
}

function PickGrid({ rhythm, activeStep, onStep }: GridProps) {
  const t = useTranslations("rhythm");
  const rowLabel = (ref: StringRef) =>
    ref === "B" ? t("bass") : ref === "B'" ? t("altBass") : String(ref);
  const column = (index: number) =>
    cn("min-w-9 flex-1", activeStep === index && "bg-surface-2");
  // Stays in place while a long pattern scrolls sideways.
  const label = "sticky left-0 z-10 w-7 shrink-0 bg-popover";
  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-max flex-col">
        <div className="flex">
          <span className={label} />
          {rhythm.steps.map((_, index) => (
            // Index as key: steps are positional
            <span key={index} className={cn(column(index), "rounded-t-xl")}>
              <BeatNumber
                beat={beatStart(rhythm, index)}
                active={activeStep === index}
              />
            </span>
          ))}
        </div>
        {PICK_ROWS.map((ref) => (
          <div key={ref} className="flex items-center">
            <span
              className={cn(
                label,
                "font-mono text-muted-foreground text-sm leading-9",
              )}
            >
              {rowLabel(ref)}
            </span>
            {rhythm.steps.map((step, index) => {
              const on = step?.strings?.includes(ref) ?? false;
              return (
                <button
                  // Index as key: steps are positional
                  key={index}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onStep(index, togglePickString(step, ref))}
                  className={cn(
                    column(index),
                    "group relative flex h-9 items-center justify-center outline-none before:absolute before:inset-x-0 before:top-1/2 before:h-px before:bg-neck-string/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  )}
                >
                  <span
                    className={cn(
                      "relative rounded-full transition-[background-color,box-shadow]",
                      on
                        ? "size-6 bg-primary ring-1 ring-chord"
                        : "size-2 bg-input group-hover:bg-muted-foreground",
                      on && activeStep === index && "ring-3",
                    )}
                  />
                </button>
              );
            })}
          </div>
        ))}
        <div className="flex">
          <span className={label} />
          {rhythm.steps.map((step, index) => (
            // Index as key: steps are positional
            <span key={index} className={cn(column(index), "rounded-b-xl")}>
              <AccentDot
                active={Boolean(step?.accent)}
                disabled={!step}
                label={t("accent")}
                onClick={() => onStep(index, toggleAccent(step))}
              />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function BeatNumber({
  beat,
  active,
}: {
  beat: number | null;
  active: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "block h-6 text-center text-muted-foreground text-xs tabular-nums leading-5",
        active && "font-semibold text-chord",
      )}
    >
      {beat}
    </span>
  );
}

function AccentDot({
  active,
  disabled,
  label,
  onClick,
}: {
  active: boolean;
  disabled: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className="flex h-9 w-full items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-30"
    >
      <span
        className={cn(
          "rounded-full border",
          active
            ? "size-3 border-chord bg-chord"
            : "size-2.5 border-muted-foreground",
        )}
      />
    </button>
  );
}
