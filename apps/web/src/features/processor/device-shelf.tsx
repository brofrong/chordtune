"use client";

import {
  createSlot,
  FX_MODULES,
  FX_TYPES,
  type FxCategory,
  type FxSlot,
} from "@chordtune/audio";
import { useTranslations } from "next-intl";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { DeviceArt } from "./device-art";
import { useDeviceText } from "./device-text";
import { MAX_DEVICES } from "./tone";
import { toneActions } from "./tone-store";

const SHELVES = [
  "dynamics",
  "drive",
  "amp",
  "tone",
  "modulation",
  "space",
] as const satisfies readonly FxCategory[];
const SAMPLES = FX_TYPES.filter((type) => type !== "output").map(
  (type) => createSlot(type) as FxSlot,
);

/** Everything that can go on the floor. */
export function DeviceShelf({
  open,
  count,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  /** Devices in the chain already. */
  count: number;
  onOpenChange: (open: boolean) => void;
  onAdded: (id: string) => void;
}) {
  const t = useTranslations("processor");
  const text = useDeviceText();
  const full = count >= MAX_DEVICES - 1;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[80dvh] max-w-4xl md:rounded-t-[2rem]"
      >
        <SheetHeader className="pb-0">
          <SheetTitle>{t("add")}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-wrap gap-x-8 gap-y-5 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {full && <p className="w-full text-sm">{t("full")}</p>}
          {SHELVES.map((category) => (
            <section key={category}>
              <h3 className="mb-2 font-medium text-muted-foreground text-sm">
                {t(`shelves.${category}`)}
              </h3>
              <div className="flex flex-wrap gap-3">
                {SAMPLES.filter(
                  ({ type }) => FX_MODULES[type].category === category,
                ).map((slot) => (
                  <button
                    key={slot.type}
                    type="button"
                    disabled={full}
                    onClick={() => {
                      onAdded(toneActions.add(slot.type));
                      onOpenChange(false);
                    }}
                    className="flex flex-col items-center gap-1.5 rounded-2xl p-1 text-xs outline-none transition-transform hover:-translate-y-1 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-40"
                  >
                    <span className="block h-22">
                      <DeviceArt slot={slot} />
                    </span>
                    {text.device(slot.type)}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
