"use client";

import { getInstrument, type InstrumentId } from "@chordtune/audio";
import { useTranslations } from "next-intl";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { CHORD_INSTRUMENTS } from "./identify";

/** Guitar, bass or ukulele and its tuning in one pill — the same setting as the tuner's. */
export function InstrumentPicker({
  instrument,
  tuningId,
  onChange,
}: {
  instrument: InstrumentId;
  tuningId: string;
  onChange: (patch: { instrument: InstrumentId; tuningId: string }) => void;
}) {
  const t = useTranslations("tuner");
  const tc = useTranslations("chords");
  const groups = CHORD_INSTRUMENTS.map((id) => ({
    id,
    label: t(`instruments.${id}`),
    tunings: getInstrument(id).tunings.map((tuning) => ({
      id: tuning.id,
      value: `${id}:${tuning.id}`,
      // keys are generated from the tuning catalogue, which the message files mirror
      label: t(`tunings.${id}.${tuning.id}` as "tunings.guitar.standard"),
    })),
  }));
  const items = groups.flatMap((group) =>
    group.tunings.map((tuning, index) => ({
      value: tuning.value,
      // The usual tuning goes without saying, and the pill stays short on a phone.
      label: index === 0 ? group.label : `${group.label} · ${tuning.label}`,
    })),
  );

  return (
    <Select
      value={`${instrument}:${tuningId}`}
      items={items}
      onValueChange={(value) => {
        for (const group of groups) {
          const tuning = group.tunings.find((item) => item.value === value);
          if (tuning) {
            onChange({ instrument: group.id, tuningId: tuning.id });
          }
        }
      }}
    >
      <SelectTrigger
        aria-label={tc("instrument")}
        className="h-10 min-w-0 max-w-full rounded-full border-border pl-4 text-muted-foreground text-sm hover:text-foreground"
      >
        <SelectValue>
          {(value) => (
            <span className="truncate">
              {items.find((item) => item.value === value)?.label}
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        align="end"
        alignItemWithTrigger={false}
        className="w-auto min-w-(--anchor-width) max-w-(--available-width)"
      >
        {groups.map((group) => (
          <SelectGroup key={group.id}>
            <SelectLabel>{group.label}</SelectLabel>
            {group.tunings.map((tuning) => (
              <SelectItem key={tuning.value} value={tuning.value}>
                {tuning.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
