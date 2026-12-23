"use client";

import { RIG_PRESETS } from "@chordtune/audio";
import {
  PART_INSTRUMENTS,
  type PartInstrument,
  pitchName,
} from "@chordtune/chord-sheet";
import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Slider } from "@/components/ui/slider";

import { retune } from "./edit";
import { changeInstrument, PART_TUNINGS, tuningOf } from "./instrument";
import type { EditPart } from "./part";

const CLEAN = "clean";
const OWN = "own";
const CAPO_FRETS = Array.from({ length: 13 }, (_, fret) => fret);

/** What a part is: its name, what it is played on and how it sounds. */
export function PartSheet({
  part,
  open,
  onOpenChange,
  onPart,
  onRemove,
}: {
  part: EditPart | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPart: (part: EditPart, merge?: string) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("editor.part");
  const locale = useLocale() === "ru" ? "ru" : "en";
  if (!part) {
    return null;
  }
  const { instrument } = part;
  const stringed = instrument === "guitar" || instrument === "bass";
  const tunings = stringed ? PART_TUNINGS[instrument] : {};
  const presets = RIG_PRESETS.filter(
    (preset) => preset.instrument === instrument && preset.group !== "song",
  );
  const tuning = tuningOf(part);
  const tuningItems = [
    ...Object.keys(tunings).map((id) => ({
      value: id,
      label: t(`tunings.${id as "standard"}`),
    })),
    ...(tuning === null
      ? [{ value: OWN, label: part.strings.map(pitchName).join(" ") }]
      : []),
  ];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        // The keyboard of a phone would come up over it.
        initialFocus={false}
        className="mx-auto max-h-[90dvh] max-w-xl overflow-y-auto"
      >
        <div className="flex flex-col gap-5 p-4 pt-0 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:px-6">
          <SheetHeader className="px-0 pb-0">
            <SheetTitle>{t("settings")}</SheetTitle>
          </SheetHeader>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="part-name">{t("name")}</Label>
              <Input
                id="part-name"
                maxLength={60}
                value={part.name}
                onChange={(event) =>
                  onPart({ ...part, name: event.target.value }, "part-name")
                }
              />
            </div>
            <Choice
              label={t("instrument")}
              value={instrument}
              // Drums have no pitch, so nothing turns into them or out of them.
              items={PART_INSTRUMENTS.filter(
                (id) => (id === "drums") === (instrument === "drums"),
              ).map((id) => ({ value: id, label: t(`instruments.${id}`) }))}
              onChange={(value) =>
                onPart(changeInstrument(part, value as PartInstrument))
              }
            />
            {stringed && (
              <>
                <Choice
                  label={t("tuning")}
                  value={tuning ?? OWN}
                  items={tuningItems}
                  onChange={(value) => {
                    const strings = tunings[value];
                    if (strings) {
                      onPart(retune(part, strings));
                    }
                  }}
                />
                <Choice
                  label={t("capo")}
                  value={String(part.capo)}
                  items={CAPO_FRETS.map((fret) => ({
                    value: String(fret),
                    label: fret === 0 ? t("noCapo") : String(fret),
                  }))}
                  onChange={(value) => onPart({ ...part, capo: Number(value) })}
                />
              </>
            )}
            {presets.length > 0 && (
              <Choice
                label={t("preset")}
                value={part.preset ?? CLEAN}
                items={[
                  { value: CLEAN, label: t("clean") },
                  ...presets.map(({ id, name }) => ({
                    value: id,
                    label: name[locale],
                  })),
                ]}
                onChange={(value) =>
                  onPart({ ...part, preset: value === CLEAN ? null : value })
                }
              />
            )}
            <div className="flex flex-col gap-1.5">
              <Label>{t("volume")}</Label>
              <Slider
                aria-label={t("volume")}
                value={[Math.round(part.volume * 100)]}
                onValueChange={(value) => {
                  const next = Array.isArray(value) ? value[0] : value;
                  onPart({ ...part, volume: (next ?? 0) / 100 }, "part-volume");
                }}
              />
            </div>
          </div>
          <Button
            variant="ghost"
            className="h-11 self-start text-destructive"
            onClick={() => {
              onOpenChange(false);
              onRemove();
            }}
          >
            <Trash2 />
            {t("remove")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Choice({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label>{label}</Label>
      <Select
        value={value}
        items={items}
        onValueChange={(next) => next !== null && onChange(next)}
      >
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
