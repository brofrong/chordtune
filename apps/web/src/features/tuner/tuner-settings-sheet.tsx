"use client";

import { getInstrument, INSTRUMENTS, midiToNoteName } from "@chordtune/audio";
import { Check, ChevronDown } from "lucide-react";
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

import { A4_MAX, A4_MIN, type TunerSettings } from "./settings";

export function TunerSettingsSheet({
  settings,
  onChange,
}: {
  settings: TunerSettings;
  onChange: (patch: Partial<TunerSettings>) => void;
}) {
  const t = useTranslations("tuner");
  const instrument = getInstrument(settings.instrument);
  const debugId = useId();
  const a4Id = useId();
  const tuningLabel = (instrumentId: string, tuningId: string) =>
    // keys are generated from the tuning catalogue, which the message files mirror
    t(`tunings.${instrumentId}.${tuningId}` as "tunings.guitar.standard");

  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button
            variant="secondary"
            size="sm"
            className="min-w-0 shrink gap-2 pr-3"
          >
            <span className="text-muted-foreground">
              {t(`instruments.${instrument.id}`)}
            </span>
            <span className="truncate">
              {tuningLabel(instrument.id, settings.tuningId)}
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

          {instrument.tunings.length > 1 && (
            <section className="flex flex-col gap-2">
              <SectionTitle className="text-base">{t("tuning")}</SectionTitle>
              <div className="grid gap-1.5">
                {instrument.tunings.map((tuning) => {
                  const selected = tuning.id === settings.tuningId;
                  return (
                    <button
                      key={tuning.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onChange({ tuningId: tuning.id })}
                      className={cn(
                        "flex min-h-11 items-center gap-2 whitespace-nowrap rounded-2xl border px-4 text-left font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
                        selected
                          ? "border-transparent bg-surface-2"
                          : "border-border hover:bg-surface-2/50",
                      )}
                    >
                      <span>{tuningLabel(instrument.id, tuning.id)}</span>
                      <span className="ml-auto font-normal text-muted-foreground sm:tracking-wide">
                        {tuning.strings
                          .map((midi) => midiToNoteName(midi).name)
                          .join(" ")}
                      </span>
                      <Check
                        className={cn(
                          "size-4 text-chord",
                          !selected && "invisible",
                        )}
                      />
                    </button>
                  );
                })}
              </div>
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
