"use client";

import type { FxNumberParam } from "@chordtune/audio";
import type { LiveDevice, LiveLatency } from "@chordtune/audio/browser";
import { Loader2, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { isCapacitor } from "@/features/song/links";
import { cn } from "@/lib/utils";

import {
  DEFAULT_INPUT_GEAR,
  MAX_GAIN_DB,
  MAX_GATE_DB,
  MIN_GAIN_DB,
  MIN_GATE_DB,
} from "./gear";
import { Knob } from "./knob";
import {
  calibrate,
  cancelCalibration,
  changeGear,
  chooseChannel,
  chooseDevice,
  readSockets,
  startGuitar,
} from "./live-rig";
import { useLevels } from "./meter";
import { useLiveState } from "./use-live";

const level = (
  id: string,
  min: number,
  max: number,
  initial: number,
): FxNumberParam => ({
  kind: "number",
  id,
  labelKey: "",
  min,
  max,
  default: initial,
  unit: "dB",
  curve: "linear",
});
const GAIN = level("gain", MIN_GAIN_DB, MAX_GAIN_DB, DEFAULT_INPUT_GEAR.gainDb);
const GATE = level("gate", MIN_GATE_DB, MAX_GATE_DB, DEFAULT_INPUT_GEAR.gateDb);

export const endPanelClass =
  "rounded-[1.75rem] border border-border bg-surface p-4 md:p-6";

/** Everything between the guitar and the first pedal. */
export function InputPanel() {
  const t = useTranslations("processor");
  const state = useLiveState();
  const { device, devices, channels, channel, gear, input, latency } = state;
  const on = input === "on";
  return (
    <section
      aria-label={t("input")}
      className={cn(
        endPanelClass,
        "grid gap-6 md:grid-cols-2 md:items-start md:gap-10",
      )}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <h2 className="font-semibold text-xl tracking-tight md:text-2xl">
          {t("input")}
        </h2>
        {devices.length > 0 || device ? (
          <DeviceSelect
            label={t("device")}
            value={device?.id ?? null}
            devices={devices}
            // The system's default input has no row of its own in the list.
            placeholder={device?.label || t("chooseDevice")}
            onChange={(id) => void chooseDevice(id)}
          />
        ) : (
          <Button
            variant="secondary"
            className="w-fit"
            onClick={() => void startGuitar()}
          >
            {t("findDevices")}
          </Button>
        )}
        {on && channels > 1 && (
          <Sockets channels={channels} channel={channel} />
        )}
        {on && channels === 1 && device?.kind === "instrument" && (
          <p className="text-muted-foreground text-sm">{t("oneChannel")}</p>
        )}
        {on && latency && <Latency latency={latency} />}
      </div>

      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-4">
          <Knob
            label={t("inputGain")}
            param={GAIN}
            value={gear.gainDb}
            onChange={(gainDb) => changeGear({ gainDb })}
          />
          <Knob
            label={t("gate")}
            param={GATE}
            value={gear.gateDb}
            disabled={!gear.gate}
            onChange={(gateDb) => changeGear({ gateDb })}
          />
          <label className="mb-8 flex items-center gap-2.5 text-sm">
            <Switch
              checked={gear.gate}
              onCheckedChange={(gate) => changeGear({ gate })}
            />
            {t("gateOn")}
          </label>
        </div>
        <Calibration />
      </div>
    </section>
  );
}

export function DeviceSelect({
  label,
  value,
  devices,
  placeholder,
  onChange,
}: {
  label: string;
  value: string | null;
  devices: readonly Pick<LiveDevice, "id" | "label">[];
  placeholder: string;
  onChange: (id: string) => void;
}) {
  const t = useTranslations("processor");
  const nameOf = (id: string | null) =>
    devices.find((device) => device.id === id)?.label || placeholder;
  return (
    <Select
      value={value}
      onValueChange={(id) => typeof id === "string" && onChange(id)}
    >
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue>{(id: string | null) => nameOf(id)}</SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {devices.map((device, i) => (
          <SelectItem key={device.id} value={device.id}>
            {device.label || t("unnamedDevice", { n: i + 1 })}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Sockets of the interface, each with its own level: pluck a string and see where it is. */
function Sockets({ channels, channel }: { channels: number; channel: number }) {
  const t = useTranslations("processor");
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const shown = useRef<number[]>([]);
  useLevels(() => {
    readSockets().forEach((peak, i) => {
      // Up at once, down softly, or a plucked string would only flash.
      const db = Math.max(peak, (shown.current[i] ?? -54) - 0.6, -54);
      shown.current[i] = db;
      const bar = bars.current[i];
      if (bar) bar.style.scale = `${Math.max(0, 1 + db / 54)} 1`;
    });
  });
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">{t("socket")}</legend>
      {Array.from({ length: Math.min(channels, 8) }, (_, i) => (
        <button
          // eslint-disable-next-line react/no-array-index-key
          key={i}
          type="button"
          aria-pressed={channel === i}
          onClick={() => chooseChannel(i)}
          className={cn(
            "flex h-13 min-w-24 flex-1 flex-col justify-center gap-1.5 rounded-2xl border px-4 text-left font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
            channel === i
              ? "border-chord/60 bg-surface-2"
              : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          {t("socketN", { n: i + 1 })}
          <span className="block h-1.5 overflow-hidden rounded-full bg-foreground/12">
            <span
              ref={(node) => {
                bars.current[i] = node;
              }}
              className="block h-full origin-left scale-x-0 rounded-full bg-tune-in"
            />
          </span>
        </button>
      ))}
    </fieldset>
  );
}

function Calibration() {
  const t = useTranslations("processor");
  const { input, calibrating, calibrated } = useLiveState();
  if (calibrating) {
    return (
      <div
        role="status"
        className="flex items-center gap-3 rounded-2xl bg-primary p-4 text-primary-foreground"
      >
        <Loader2 className="size-5 shrink-0 animate-spin" />
        <span className="flex-1 font-semibold">
          {t(calibrating === "silence" ? "keepSilent" : "strumHard")}
        </span>
        <button
          type="button"
          onClick={cancelCalibration}
          className="h-9 rounded-full px-3 font-medium text-sm outline-none hover:bg-current/10 focus-visible:ring-3 focus-visible:ring-current/45"
        >
          {t("cancel")}
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        size="lg"
        className="w-fit"
        disabled={input !== "on"}
        onClick={() => void calibrate()}
      >
        <SlidersHorizontal className="size-5" />
        {t("calibrate")}
      </Button>
      <p
        role="status"
        className={cn(
          "text-sm",
          calibrated && calibrated !== "done"
            ? "text-destructive"
            : "text-muted-foreground",
        )}
      >
        {t(
          calibrated === "done"
            ? "calibrated"
            : calibrated === "nothing-heard"
              ? "calibrationSilent"
              : calibrated === "not-quiet"
                ? "calibrationNoisy"
                : "calibrateHint",
        )}
      </p>
    </div>
  );
}

const BLUETOOTH = /airpods|bluetooth|buds|wh-|wf-|hands-?free/i;

/** What the browser says the delay is, how it feels and what to do about it. */
function Latency({ latency }: { latency: LiveLatency }) {
  const t = useTranslations("processor");
  const { outputs, outputId } = useLiveState();
  const total = Math.round(latency.total);
  const output = outputs.find(({ id }) => id === outputId)?.label ?? "";
  const feel =
    total <= 15
      ? "latencyGreat"
      : total <= 28
        ? "latencyFine"
        : total <= 45
          ? "latencyFelt"
          : "latencyBad";
  return (
    <details className="group/latency rounded-2xl bg-surface-2/60 px-4 py-3 text-sm">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="font-semibold text-base tabular-nums">
          {t("latency", { ms: total })}
        </span>
        <span className="text-muted-foreground">{t(feel)}</span>
        <span className="ml-auto text-chord group-open/latency:hidden">
          {t("latencyHow")}
        </span>
      </summary>
      <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-4 text-muted-foreground marker:text-chord">
        {BLUETOOTH.test(output) && (
          <li className="font-medium text-foreground">
            {t("latencyBluetooth")}
          </li>
        )}
        <li>{t("latencyWired")}</li>
        <li>{t("latencyBuffer")}</li>
        <li>{t("latencySame")}</li>
        <li>{t("latencyBrowser")}</li>
        {(isCapacitor || latency.input === null || latency.output === null) && (
          <li>{t("latencyPhone")}</li>
        )}
        <li>
          {t(
            latency.input === null || latency.output === null
              ? "latencyPartly"
              : "latencyEstimate",
          )}
        </li>
      </ul>
    </details>
  );
}
