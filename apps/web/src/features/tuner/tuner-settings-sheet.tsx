"use client";

import {
  getInstrument,
  INSTRUMENTS,
  midiToNoteName,
  type Tuning,
} from "@chordtune/audio";
import { Check, ChevronDown, Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { noteLabel, stringNumber } from "./reading";
import {
  A4_MAX,
  A4_MIN,
  OWN_NOTE_MAX,
  OWN_NOTE_MIN,
  OWN_STRINGS_MAX,
  OWN_STRINGS_MIN,
  OWN_TUNING_ID,
  type TunerSettings,
} from "./settings";

export function TunerSettingsSheet({
  settings,
  tuning,
  compact,
  onChange,
}: {
  settings: TunerSettings;
  /** The tuning the settings add up to. */
  tuning: Tuning;
  /** Something stands next to the button: on a phone it names the tuning alone. */
  compact: boolean;
  onChange: (patch: Partial<TunerSettings>) => void;
}) {
  const t = useTranslations("tuner");
  const instrument = getInstrument(settings.instrument);
  const toneId = useId();
  const debugId = useId();
  const a4Id = useId();
  const tuningLabel = (instrumentId: string, tuningId: string) =>
    // keys are generated from the tuning catalogue, which the message files mirror
    tuningId === OWN_TUNING_ID
      ? t("own")
      : t(`tunings.${instrumentId}.${tuningId}` as "tunings.guitar.standard");
  const ownStrings = settings.own[settings.instrument];
  const changeOwn = (strings: readonly number[]) =>
    onChange({
      tuningId: OWN_TUNING_ID,
      own: { ...settings.own, [settings.instrument]: strings },
    });

  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button variant="secondary" className="min-w-0 shrink gap-2 pr-3">
            <span
              className={cn(
                "text-muted-foreground",
                compact && "max-sm:sr-only",
              )}
            >
              {t(`instruments.${instrument.id}`)}
            </span>
            <span className="truncate">
              {tuningLabel(instrument.id, tuning.id)}
            </span>
            <ChevronDown className="size-4 text-muted-foreground" />
          </Button>
        }
      />
      <SheetContent side="bottom" className="mx-auto max-h-[85dvh] max-w-xl">
        <SheetHeader>
          <SheetTitle>{t("settings")}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-6 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <section className="flex flex-col gap-2">
            <SectionTitle className="text-base">{t("instrument")}</SectionTitle>
            <Segmented
              label={t("instrument")}
              options={INSTRUMENTS.map(({ id }) => ({
                id,
                label: t(`instruments.${id}`),
              }))}
              value={settings.instrument}
              onChange={(id) => {
                if (id !== settings.instrument) {
                  onChange({
                    instrument: id,
                    tuningId: getInstrument(id).tunings[0]?.id ?? "standard",
                  });
                }
              }}
              // The names differ a lot in length: share the width by text, not equally.
              className="w-full [&>button]:px-1"
            />
          </section>

          {tuning.strings.length > 0 && (
            <section className="flex flex-col gap-2">
              <SectionTitle className="text-base">{t("tuning")}</SectionTitle>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {instrument.tunings.map(({ id, strings }) => (
                  <TuningOption
                    key={id}
                    label={tuningLabel(instrument.id, id)}
                    strings={strings}
                    selected={id === tuning.id}
                    onSelect={() => onChange({ tuningId: id })}
                  />
                ))}
                <TuningOption
                  label={t("own")}
                  strings={ownStrings ?? []}
                  selected={tuning.id === OWN_TUNING_ID}
                  // Starts from the tuning at hand: an own one is usually a step away from it.
                  onSelect={() => changeOwn(ownStrings ?? tuning.strings)}
                />
              </div>
              {tuning.id === OWN_TUNING_ID && (
                <OwnStrings strings={tuning.strings} onChange={changeOwn} />
              )}
            </section>
          )}

          <section className="flex flex-col gap-3">
            <SectionTitle
              id={a4Id}
              className="text-base"
              note={
                <span className="tabular-nums">
                  {t("hz", { value: settings.a4 })}
                </span>
              }
            >
              {t("a4")}
            </SectionTitle>
            <Slider
              aria-labelledby={a4Id}
              min={A4_MIN}
              max={A4_MAX}
              step={1}
              value={[settings.a4]}
              onValueChange={(value) => {
                const a4 = Array.isArray(value) ? value[0] : value;
                if (typeof a4 === "number") {
                  onChange({ a4 });
                }
              }}
            />
          </section>

          {tuning.strings.length > 0 && (
            <section className="flex items-center justify-between gap-4">
              <Label htmlFor={toneId} className="font-semibold text-base">
                {t("tone")}
              </Label>
              <Switch
                id={toneId}
                checked={settings.tone}
                onCheckedChange={(tone) => onChange({ tone })}
              />
            </section>
          )}

          <section className="flex items-center justify-between">
            <Label htmlFor={debugId} className="font-semibold text-base">
              {t("debug")}
            </Label>
            <Switch
              id={debugId}
              checked={settings.debug}
              onCheckedChange={(debug) => onChange({ debug })}
            />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function TuningOption({
  label,
  strings,
  selected,
  onSelect,
}: {
  label: string;
  strings: readonly number[];
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-11 items-center gap-2 whitespace-nowrap rounded-2xl border px-4 text-left font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
        selected
          ? "border-transparent bg-surface-2"
          : "border-border hover:bg-surface-2/50",
      )}
    >
      <span>{label}</span>
      <span className="ml-auto truncate font-normal text-muted-foreground">
        {strings.map((midi) => midiToNoteName(midi).name).join(" ")}
      </span>
      <Check
        className={cn("size-4 shrink-0 text-chord", !selected && "hidden")}
      />
    </button>
  );
}

/** One line per string, the thinnest on top, as the strings lie in front of the player. */
function OwnStrings({
  strings,
  onChange,
}: {
  strings: readonly number[];
  onChange: (strings: readonly number[]) => void;
}) {
  const t = useTranslations("tuner");
  const count = strings.length;
  const move = (index: number, by: number) =>
    onChange(strings.map((midi, i) => (i === index ? midi + by : midi)));

  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border p-2">
      {strings
        .map((midi, index) => ({ midi, index }))
        .reverse()
        .map(({ midi, index }) => {
          const number = stringNumber(index, count);
          return (
            <div key={index} className="flex items-center gap-2 pl-2">
              <span className="flex-1 text-muted-foreground">
                {t("string", { number })}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("lower", { number })}
                disabled={midi <= OWN_NOTE_MIN}
                onClick={() => move(index, -1)}
              >
                <Minus />
              </Button>
              <span className="w-10 text-center font-semibold text-base tabular-nums">
                {noteLabel(midi)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("raise", { number })}
                disabled={midi >= OWN_NOTE_MAX}
                onClick={() => move(index, 1)}
              >
                <Plus />
              </Button>
            </div>
          );
        })}
      <div className="flex gap-2 pt-1">
        <Button
          variant="secondary"
          size="sm"
          className="flex-1"
          disabled={count <= OWN_STRINGS_MIN}
          onClick={() => onChange(strings.slice(1))}
        >
          {t("fewerStrings")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="flex-1"
          disabled={count >= OWN_STRINGS_MAX}
          // The next string down is usually a fourth lower.
          onClick={() =>
            onChange([
              Math.max(OWN_NOTE_MIN, (strings[0] ?? OWN_NOTE_MIN) - 5),
              ...strings,
            ])
          }
        >
          {t("moreStrings")}
        </Button>
      </div>
    </div>
  );
}
