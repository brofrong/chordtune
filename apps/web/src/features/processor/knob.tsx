"use client";

import { fxKnobPosition, type FxNumberParam } from "@chordtune/audio";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { formatValue, nudge, readValue, turn } from "./values";

/** Travel of the pointer for the whole scale. */
const TRAVEL_PX = 190;
const FINE = 0.2;
const WHEEL_TRAVEL = 1400;
const DOUBLE_TAP_MS = 320;
const TAP_PX = 4;
/** A wheel that is scrolling the page may pass over a knob without turning it. */
const SCROLLING_MS = 350;

const SIZE = 72;
const CENTRE = SIZE / 2;
const ARC = 32;
const SWEEP = 270;

const round = (value: number) => Math.round(value * 100) / 100;

function point(position: number, radius: number) {
  const angle = ((position - 0.5) * SWEEP * Math.PI) / 180;
  return `${round(CENTRE + radius * Math.sin(angle))} ${round(CENTRE - radius * Math.cos(angle))}`;
}

function arc(from: number, to: number) {
  const [a, b] = from < to ? [from, to] : [to, from];
  const large = (b - a) * SWEEP > 180 ? 1 : 0;
  return `M${point(a, ARC)}A${ARC} ${ARC} 0 ${large} 1 ${point(b, ARC)}`;
}

let scrolledAt = 0;
if (typeof window !== "undefined") {
  window.addEventListener("scroll", () => (scrolledAt = performance.now()), {
    capture: true,
    passive: true,
  });
}

export function useValueText() {
  const locale = useLocale();
  const t = useTranslations("processor.units");
  const names = {
    dB: t("dB"),
    Hz: t("Hz"),
    kHz: t("kHz"),
    ms: t("ms"),
    s: t("s"),
  };
  return (value: number, unit: FxNumberParam["unit"]) =>
    formatValue(value, unit, locale, names);
}

/**
 * A knob in the ink of the surface it stands on. Drag it up or right, roll the wheel over it, use
 * the arrows; hold Shift to be precise. A double click returns the default, a click on the number
 * lets you type it.
 */
export function Knob({
  label,
  param,
  value,
  onChange,
  format,
  disabled,
  className,
}: {
  label: string;
  param: FxNumberParam;
  value: number;
  onChange: (value: number) => void;
  /** Instead of the number with the unit of the parameter. */
  format?: (value: number) => string;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("processor");
  const valueText = useValueText();
  const text = format ? format(value) : valueText(value, param.unit);
  const labelId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    position: number;
    moved: boolean;
  } | null>(null);
  const tappedAt = useRef(0);
  const [held, setHeld] = useState(false);

  const position = fxKnobPosition(param, value);
  // Knobs with a zero in the middle fill from there.
  const origin = param.min < 0 && param.max > 0 ? fxKnobPosition(param, 0) : 0;

  const latest = useRef({ param, value, onChange, disabled });
  useEffect(() => {
    latest.current = { param, value, onChange, disabled };
  });

  // React attaches wheel listeners as passive, and then the page scrolls along.
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let exact: number | null = null;
    let at = 0;
    const onWheel = (event: WheelEvent) => {
      const now = performance.now();
      const {
        param: spec,
        value: from,
        onChange: set,
        disabled: off,
      } = latest.current;
      if (off || event.ctrlKey || now - scrolledAt < SCROLLING_MS) return;
      event.preventDefault();
      // A slow wheel moves by less than one step: remember where it really is.
      if (exact === null || now - at > 400) exact = fxKnobPosition(spec, from);
      at = now;
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : 1;
      const delta = (event.deltaY || event.deltaX) * lines;
      const next = turn(
        spec,
        exact,
        (-delta / WHEEL_TRAVEL) * (event.shiftKey ? FINE : 1),
        event.shiftKey,
      );
      exact = next.position;
      if (next.value !== from) set(next.value);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  const reset = () => onChange(param.default);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey) return;
    const size = event.shiftKey ? "fine" : "normal";
    const next = {
      ArrowUp: () => nudge(param, value, 1, size),
      ArrowRight: () => nudge(param, value, 1, size),
      ArrowDown: () => nudge(param, value, -1, size),
      ArrowLeft: () => nudge(param, value, -1, size),
      PageUp: () => nudge(param, value, 1, "page"),
      PageDown: () => nudge(param, value, -1, "page"),
      Home: () => param.min,
      End: () => param.max,
      Backspace: () => param.default,
      Delete: () => param.default,
    }[event.key];
    if (!next) return;
    event.preventDefault();
    onChange(next());
  };

  return (
    <div
      className={cn(
        "flex w-19 flex-col items-center md:w-21",
        disabled && "pointer-events-none opacity-35",
        className,
      )}
    >
      <Value
        text={text}
        param={param}
        label={label}
        strong={held}
        onChange={onChange}
      />
      <div
        ref={ref}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={labelId}
        aria-valuemin={param.min}
        aria-valuemax={param.max}
        aria-valuenow={value}
        aria-valuetext={text}
        aria-disabled={disabled}
        title={t("knobHint")}
        className="relative size-18 md:size-20 cursor-ns-resize touch-none select-none rounded-full outline-none focus-visible:ring-3 focus-visible:ring-current/45"
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            position,
            moved: false,
          };
          setHeld(true);
        }}
        onPointerMove={(event) => {
          const from = drag.current;
          if (!from) return;
          const dx = event.clientX - from.x;
          const dy = event.clientY - from.y;
          if (!from.moved && Math.hypot(dx, dy) < TAP_PX) return;
          from.moved = true;
          from.x = event.clientX;
          from.y = event.clientY;
          const next = turn(
            param,
            from.position,
            ((dx - dy) / TRAVEL_PX) * (event.shiftKey ? FINE : 1),
            event.shiftKey,
          );
          from.position = next.position;
          if (next.value !== value) onChange(next.value);
        }}
        onPointerUp={() => {
          const tapped = drag.current && !drag.current.moved;
          drag.current = null;
          setHeld(false);
          if (!tapped) return;
          const now = performance.now();
          if (now - tappedAt.current < DOUBLE_TAP_MS) {
            tappedAt.current = 0;
            reset();
          } else {
            tappedAt.current = now;
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
          setHeld(false);
        }}
      >
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="size-full" aria-hidden>
          <path
            d={arc(0, 1)}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.2}
            strokeWidth={4}
            strokeLinecap="round"
          />
          {Math.abs(position - origin) > 0.002 && (
            <path
              d={arc(origin, position)}
              fill="none"
              stroke="currentColor"
              strokeWidth={4}
              strokeLinecap="round"
            />
          )}
          <circle
            cx={CENTRE}
            cy={CENTRE}
            r={held ? 25.5 : 24.5}
            fill="currentColor"
          />
          <line
            x1={CENTRE}
            x2={CENTRE}
            y1={CENTRE - 20}
            y2={CENTRE - 9}
            stroke="var(--a, var(--background))"
            strokeWidth={4.5}
            strokeLinecap="round"
            transform={`rotate(${round((position - 0.5) * SWEEP)} ${CENTRE} ${CENTRE})`}
          />
        </svg>
      </div>
      <span
        id={labelId}
        className="-mt-1.5 max-w-full truncate text-center font-medium text-[13px]"
      >
        {label}
      </span>
    </div>
  );
}

function Value({
  text,
  param,
  label,
  strong,
  onChange,
}: {
  text: string;
  param: FxNumberParam;
  label: string;
  strong: boolean;
  onChange: (value: number) => void;
}) {
  const t = useTranslations("processor");
  const [draft, setDraft] = useState<string | null>(null);
  const box =
    "h-7 w-full rounded-full text-center text-[13px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-current/45";
  if (draft === null) {
    return (
      <button
        type="button"
        aria-label={t("typeValue", { name: label, value: text })}
        onClick={() => setDraft(text)}
        className={cn(
          box,
          "cursor-text whitespace-nowrap transition-colors hover:bg-current/10",
          strong && "font-bold text-[15px]",
        )}
      >
        {text}
      </button>
    );
  }
  const commit = () => {
    const value = readValue(draft, param);
    if (value !== null) onChange(value);
    setDraft(null);
  };
  return (
    <input
      autoFocus
      value={draft}
      inputMode={param.min < 0 ? "text" : "decimal"}
      aria-label={label}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
        if (event.key === "Escape") setDraft(null);
      }}
      // 16px on phones, or iOS zooms the page in.
      className={cn(box, "bg-current/10 text-base md:text-[13px]")}
    />
  );
}
