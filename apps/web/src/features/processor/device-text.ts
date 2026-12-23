"use client";

import type { FxParam, FxSlot, FxType } from "@chordtune/audio";
import { useTranslations } from "next-intl";

/** Names of devices, knobs and choices. The keys come from the engine, the texts live here. */
export function useDeviceText() {
  const t = useTranslations();
  // The message files mirror `FX_MODULES`; a test checks that nothing is missing.
  const text = (key: string) => t(key as "fx.amp.name");
  return {
    device: (type: FxType) => text(`fx.${type}.name`),
    param: (param: FxParam) => text(param.labelKey),
    option: (option: { labelKey: string }) => text(option.labelKey),
    /** The name on the label of this very device: an amp is called by its voice. */
    title: (slot: FxSlot) => {
      if (slot.type === "amp") {
        return text(`fx.amp.options.voice.${slot.params.voice}`);
      }
      if (slot.type === "cabinet") {
        return text(`fx.cabinet.options.cab.${slot.params.cab}`);
      }
      return text(`fx.${slot.type}.name`);
    },
  };
}
