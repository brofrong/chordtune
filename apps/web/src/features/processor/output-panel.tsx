"use client";

import { FX_MODULES, type FxNumberParam, type FxSlot } from "@chordtune/audio";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

import { useDeviceText } from "./device-text";
import { DEFAULT_GEAR } from "./gear";
import { DeviceSelect, endPanelClass } from "./input-panel";
import { Knob } from "./knob";
import { chooseOutput, setVolume } from "./live-rig";
import { toneActions } from "./tone-store";
import { useLiveState } from "./use-live";

const SYSTEM = "system";
const VOLUME: FxNumberParam = {
  kind: "number",
  id: "volume",
  labelKey: "",
  min: 0,
  max: 100,
  default: DEFAULT_GEAR.volume * 100,
  unit: "%",
  curve: "linear",
};

/** Where the sound goes and how loud. */
export function OutputPanel({ slot }: { slot: FxSlot<"output"> }) {
  const t = useTranslations("processor");
  const text = useDeviceText();
  const { outputs, outputId, volume } = useLiveState();
  const { level, ceiling } = FX_MODULES.output.params;
  return (
    <section
      aria-label={t("output")}
      className={cn(
        endPanelClass,
        "grid gap-6 md:grid-cols-2 md:items-start md:gap-10",
      )}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <h2 className="font-semibold text-xl tracking-tight md:text-2xl">
          {t("output")}
        </h2>
        {outputs.length > 0 && (
          <DeviceSelect
            label={t("outputDevice")}
            value={outputId ?? SYSTEM}
            devices={[{ id: SYSTEM, label: t("systemOutput") }, ...outputs]}
            placeholder={t("systemOutput")}
            onChange={(id) => void chooseOutput(id === SYSTEM ? null : id)}
          />
        )}
        <p className="text-muted-foreground text-sm">{t("outputHint")}</p>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-4">
        <Knob
          label={t("volume")}
          param={VOLUME}
          value={Math.round(volume * 100)}
          onChange={(percent) => setVolume(percent / 100)}
        />
        {[level, ceiling].map((param) => (
          <Knob
            key={param.id}
            label={text.param(param)}
            param={param}
            value={(slot.params as Record<string, number>)[param.id]}
            onChange={(value) => toneActions.param(slot.id, param.id, value)}
          />
        ))}
      </div>
    </section>
  );
}
