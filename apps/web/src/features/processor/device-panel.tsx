"use client";

import {
  FX_MODULES,
  type FxChoiceParam,
  type FxNumberParam,
  type FxParam,
  fxParamList,
  type FxParamValue,
  type FxSlot,
  RIG_MAX_TEMPO,
  RIG_MIN_TEMPO,
  syncedDelayMs,
} from "@chordtune/audio";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileAudio,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useToast } from "@/components/toast";
import { cn } from "@/lib/utils";

import { Faceplate } from "./device-art";
import { paintOf } from "./device-look";
import { useDeviceText } from "./device-text";
import { Knob, useValueText } from "./knob";
import { openCabinet } from "./live-rig";
import { isMainKnob } from "./main-knobs";
import { ResponseCurve } from "./response-curve";
import { SpeakerMic } from "./speaker-mic";
import { toneActions } from "./tone-store";
import { useLiveState } from "./use-live";

const actionClass =
  "data-move:max-[345px]:hidden grid size-9 md:size-10 place-items-center rounded-full outline-none transition-colors hover:bg-current/10 focus-visible:ring-3 focus-visible:ring-current/45 disabled:pointer-events-none disabled:opacity-25 [&_svg]:size-5";

/** The open device: its knobs at full size on its own colour. */
export function DevicePanel({
  slot,
  tempo,
  first,
  last,
  onRemove,
}: {
  slot: FxSlot;
  tempo: number;
  first: boolean;
  last: boolean;
  onRemove: () => void;
}) {
  const t = useTranslations("processor");
  const text = useDeviceText();
  const { a } = paintOf(slot);
  const name = text.device(slot.type);
  // These two draw what they do in their own way.
  const hasFace = slot.type !== "eq" && slot.type !== "cabinet";
  return (
    <section
      aria-label={name}
      style={
        {
          "--a": slot.enabled ? a : "var(--surface-2)",
          "--ink": slot.enabled ? "var(--on-pastel)" : "var(--foreground)",
        } as React.CSSProperties
      }
      className="rounded-[1.75rem] bg-(--a) p-4 pt-2 text-(--ink) transition-colors duration-200 md:p-6 md:pt-5"
    >
      <header className="flex items-center md:gap-1">
        <h2 className="min-w-0 flex-1 truncate font-semibold text-xl tracking-tight md:text-2xl">
          {name}
        </h2>
        <button
          type="button"
          className={actionClass}
          data-move
          disabled={first}
          aria-label={t("moveLeft")}
          title={t("moveLeft")}
          onClick={() => toneActions.move(slot.id, -1)}
        >
          <ChevronLeft />
        </button>
        <button
          type="button"
          className={actionClass}
          data-move
          disabled={last}
          aria-label={t("moveRight")}
          title={t("moveRight")}
          onClick={() => toneActions.move(slot.id, 1)}
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          className={actionClass}
          aria-label={t("remove")}
          title={t("remove")}
          onClick={onRemove}
        >
          <Trash2 />
        </button>
        <BigFootswitch slot={slot} name={name} />
      </header>
      <div className="mt-2 flex gap-10 md:mt-4">
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col gap-5",
            hasFace && "md:max-w-[38rem] md:flex-none",
          )}
        >
          <Controls slot={slot} tempo={tempo} />
        </div>
        {hasFace && (
          <Faceplate slot={slot} className="hidden min-w-0 flex-1 md:block" />
        )}
      </div>
    </section>
  );
}

function BigFootswitch({ slot, name }: { slot: FxSlot; name: string }) {
  const t = useTranslations("processor");
  return (
    <button
      type="button"
      role="switch"
      aria-checked={slot.enabled}
      aria-label={name}
      title={t(slot.enabled ? "turnOff" : "turnOn")}
      onClick={() => toneActions.enabled(slot.id, !slot.enabled)}
      className="group/foot ml-1 flex items-center gap-2 rounded-full p-1 outline-none focus-visible:ring-3 focus-visible:ring-current/45"
    >
      <span
        className={cn(
          "size-2.5 rounded-full transition-shadow",
          slot.enabled
            ? "bg-led shadow-[0_0_0_4px_color-mix(in_oklab,var(--led)_28%,transparent)]"
            : "bg-current/30",
        )}
      />
      <span className="grid size-13 place-items-center rounded-full bg-current/15 transition-transform group-active/foot:scale-93">
        <span
          className="grid size-10 place-items-center rounded-full"
          style={{
            backgroundColor: "color-mix(in oklab, var(--a) 30%, white)",
          }}
        >
          <span className="size-5 rounded-full bg-on-pastel/12" />
        </span>
      </span>
    </button>
  );
}

function Controls({ slot, tempo }: { slot: FxSlot; tempo: number }) {
  switch (slot.type) {
    case "cabinet":
      return <CabinetControls slot={slot} />;
    case "eq":
      return (
        <>
          <ResponseCurve
            slot={slot}
            top={18}
            bottom={-18}
            className="h-24 w-full rounded-2xl bg-current/8 md:h-28"
          />
          <Knobs slot={slot} />
        </>
      );
    case "delay":
      return <DelayControls slot={slot} tempo={tempo} />;
    case "wah":
      return (
        <>
          <Choices slot={slot} />
          <Knobs
            slot={slot}
            hide={[slot.params.mode === "auto" ? "position" : "sensitivity"]}
          />
        </>
      );
    default:
      return (
        <>
          <Choices slot={slot} />
          <Knobs slot={slot} />
        </>
      );
  }
}

const change = (slot: FxSlot, param: FxParam, value: FxParamValue) =>
  toneActions.param(slot.id, param.id, value);

const isChoice = (param: FxParam): param is FxChoiceParam =>
  param.kind === "choice";
const isNumber = (param: FxParam): param is FxNumberParam =>
  param.kind === "number";

function Choices({ slot }: { slot: FxSlot }) {
  return fxParamList(slot.type)
    .filter(isChoice)
    .map((param) => <Choice key={param.id} slot={slot} param={param} />);
}

export function Choice({
  slot,
  param,
}: {
  slot: FxSlot;
  param: FxChoiceParam;
}) {
  const text = useDeviceText();
  const value = (slot.params as Record<string, FxParamValue>)[param.id];
  const row = useRef<HTMLDivElement>(null);
  // A phone shows a part of the row: the chosen one has to be in it.
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>(
      "[aria-pressed=true]",
    );
    if (!row.current || !chosen) return;
    row.current.scrollLeft =
      chosen.offsetLeft - (row.current.clientWidth - chosen.offsetWidth) / 2;
  }, [value]);
  return (
    <fieldset className="-mx-4 min-w-0 md:mx-0">
      <legend className="sr-only">{text.param(param)}</legend>
      <div
        ref={row}
        className="relative flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] md:flex-wrap md:px-0"
      >
        {param.options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => change(slot, param, option.value)}
            className={cn(
              "h-9 shrink-0 rounded-full px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-current/45",
              value === option.value
                ? "bg-(--ink) text-(--a)"
                : "bg-current/10 hover:bg-current/18",
            )}
          >
            {text.option(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Knobs({
  slot,
  hide = [],
  tempo,
}: {
  slot: FxSlot;
  hide?: readonly string[];
  /** The tempo of the tone, where it stands in for a knob of the device. */
  tempo?: number;
}) {
  const t = useTranslations("processor");
  const text = useDeviceText();
  const [open, setOpen] = useState(false);
  const values = slot.params as Record<string, number>;
  const params = fxParamList(slot.type)
    .filter(isNumber)
    .filter(({ id }) => !hide.includes(id));
  const rest = params.filter(({ id }) => !isMainKnob(slot.type, id));
  const main = params.length - rest.length + (tempo === undefined ? 0 : 1);
  return (
    <div className="flex flex-col gap-1">
      <div
        className={cn(
          "flex flex-wrap justify-center gap-x-2 gap-y-4 sm:justify-start sm:gap-x-5",
          // Four fit a phone when they share its width evenly.
          main > 3 &&
            "max-sm:grid max-sm:grid-cols-4 max-sm:justify-items-center max-sm:gap-x-0",
        )}
      >
        {tempo !== undefined && (
          <Knob
            label={t("tempo")}
            param={TEMPO}
            value={tempo}
            format={(value) => String(Math.round(value))}
            onChange={(value) => toneActions.tempo(Math.round(value))}
          />
        )}
        {params.map((param) => (
          <Knob
            key={param.id}
            label={text.param(param)}
            param={param}
            value={values[param.id]}
            onChange={(value) => change(slot, param, value)}
            className={cn(
              rest.includes(param) && "max-md:order-1",
              rest.includes(param) && !open && "max-md:hidden",
            )}
          />
        ))}
      </div>
      {rest.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="-mb-2 flex h-11 items-center gap-1 self-center rounded-full px-4 font-medium text-sm outline-none transition-colors hover:bg-current/10 focus-visible:ring-3 focus-visible:ring-current/45 md:hidden"
        >
          {t(open ? "lessKnobs" : "moreKnobs")}
          <ChevronDown
            aria-hidden
            className={cn("size-4 transition-transform", open && "rotate-180")}
          />
        </button>
      )}
    </div>
  );
}

const TEMPO: FxNumberParam = {
  kind: "number",
  id: "tempo",
  labelKey: "",
  min: RIG_MIN_TEMPO,
  max: RIG_MAX_TEMPO,
  default: 120,
  unit: "level",
  curve: "linear",
};
const TAPS_APART_MS = 2000;

function DelayControls({
  slot,
  tempo,
}: {
  slot: FxSlot<"delay">;
  tempo: number;
}) {
  const t = useTranslations("processor");
  const valueText = useValueText();
  const taps = useRef<number[]>([]);
  const { sync } = slot.params;
  const synced = sync !== "off";
  const tap = () => {
    const now = performance.now();
    const last = taps.current.at(-1);
    taps.current =
      last !== undefined && now - last < TAPS_APART_MS
        ? [...taps.current.slice(-4), now]
        : [now];
    const [from] = taps.current;
    const beats = taps.current.length - 1;
    if (beats > 0) {
      toneActions.tempo(
        Math.min(
          RIG_MAX_TEMPO,
          Math.max(RIG_MIN_TEMPO, Math.round((60_000 * beats) / (now - from))),
        ),
      );
    }
  };
  return (
    <>
      <Choices slot={slot} />
      <Knobs
        slot={slot}
        hide={synced ? ["time"] : []}
        tempo={synced ? tempo : undefined}
      />
      {sync !== "off" && (
        <div className="flex items-center gap-3">
          <button
            type="button"
            // On press, not on release: the beat is when the finger lands.
            onPointerDown={tap}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") tap();
            }}
            className="h-11 rounded-full bg-(--ink) px-6 font-semibold text-(--a) text-sm outline-none transition-transform focus-visible:ring-3 focus-visible:ring-current/45 active:scale-95"
          >
            {t("tapTempo")}
          </button>
          <span className="text-sm tabular-nums opacity-75">
            {valueText(Math.round(syncedDelayMs(sync, tempo)), "ms")}
          </span>
        </div>
      )}
    </>
  );
}

function CabinetControls({ slot }: { slot: FxSlot<"cabinet"> }) {
  const t = useTranslations("processor");
  const toast = useToast();
  const { cab, mic } = slot.params;
  const { cabinet } = useLiveState();
  const micParam = FX_MODULES.cabinet.params.mic;
  const hasSpeaker =
    cab !== "direct" && cab !== "user" && cab !== "acoustic-body";
  return (
    <>
      <Choices slot={slot} />
      {cab === "user" && (
        <div className="flex min-w-0 items-center gap-3">
          <label className="flex shrink-0 h-11 w-fit cursor-pointer items-center gap-2 rounded-full bg-(--ink) px-5 font-semibold text-(--a) text-sm focus-within:ring-3 focus-within:ring-current/45">
            <FileAudio className="size-4" />
            {t("openImpulse")}
            <input
              type="file"
              accept="audio/*,.wav"
              className="sr-only"
              onChange={(event) => {
                const [file] = event.target.files ?? [];
                event.target.value = "";
                if (!file) return;
                openCabinet(file).then(
                  (name) => toast(t("impulseOpened", { name })),
                  () => toast(t("badFile"), "error"),
                );
              }}
            />
          </label>
          {cabinet && (
            <span className="min-w-0 truncate text-sm">{cabinet.name}</span>
          )}
        </div>
      )}
      <div
        className={cn(
          "grid gap-5 md:items-center md:gap-8",
          hasSpeaker && "md:grid-cols-[auto_1fr]",
        )}
      >
        {hasSpeaker && (
          <SpeakerMic
            value={mic}
            param={micParam}
            onChange={(value) => change(slot, micParam, value)}
          />
        )}
        <div className="flex min-w-0 flex-col gap-4">
          <ResponseCurve
            slot={slot}
            cabinet={cabinet}
            top={14}
            bottom={-34}
            className="h-16 w-full rounded-2xl bg-current/8"
          />
          <Knobs slot={slot} hide={["mic"]} />
        </div>
      </div>
    </>
  );
}
