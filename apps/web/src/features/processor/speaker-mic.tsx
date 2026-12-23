"use client";

import type { FxNumberParam } from "@chordtune/audio";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { nudge, roundValue } from "./values";

const SIZE = 200;
const CENTRE = SIZE / 2;
/** From the dust cap to the rim: how far the microphone travels. */
const REACH = 78;

/** The microphone in front of a speaker: at the centre it is bright, at the edge it is dark. */
export function SpeakerMic({
  value,
  param,
  onChange,
}: {
  value: number;
  param: FxNumberParam;
  onChange: (value: number) => void;
}) {
  const t = useTranslations("processor");
  const ref = useRef<SVGSVGElement>(null);
  const x = CENTRE + REACH * (1 - value / 100);

  const follow = (event: React.PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const at = ((event.clientX - box.left) / box.width) * SIZE;
    // Either side of the cone sounds the same, so both work.
    const away = Math.min(1, Math.abs(at - CENTRE) / REACH);
    onChange(roundValue(param, (1 - away) * 100));
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <svg
        ref={ref}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="slider"
        tabIndex={0}
        aria-label={t("micPlace")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-valuetext={t(
          value > 66 ? "micCentre" : value > 33 ? "micBetween" : "micEdge",
        )}
        className="size-40 cursor-ew-resize touch-none select-none rounded-full outline-none focus-visible:ring-3 focus-visible:ring-current/45 md:size-44"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          follow(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            follow(event);
          }
        }}
        onDoubleClick={() => onChange(param.default)}
        onKeyDown={(event) => {
          const step = {
            ArrowLeft: 1,
            ArrowUp: 1,
            ArrowRight: -1,
            ArrowDown: -1,
          }[event.key] as 1 | -1 | undefined;
          if (!step) return;
          event.preventDefault();
          onChange(nudge(param, value, step, "normal"));
        }}
      >
        <circle cx={CENTRE} cy={CENTRE} r={98} fill="currentColor" />
        {[88, 70, 52].map((r) => (
          <circle
            key={r}
            cx={CENTRE}
            cy={CENTRE}
            r={r}
            fill="none"
            stroke="var(--a)"
            strokeWidth={2}
            opacity={0.35}
          />
        ))}
        <circle cx={CENTRE} cy={CENTRE} r={30} fill="var(--a)" opacity={0.55} />
        <line
          x1={CENTRE}
          x2={CENTRE + REACH}
          y1={CENTRE}
          y2={CENTRE}
          stroke="var(--a)"
          strokeWidth={2}
          strokeDasharray="1 7"
          strokeLinecap="round"
        />
        <circle
          cx={x}
          cy={CENTRE}
          r={15}
          fill="color-mix(in oklab, var(--a) 30%, white)"
          stroke="currentColor"
          strokeWidth={4}
        />
        <circle cx={x} cy={CENTRE} r={5} fill="currentColor" />
      </svg>
      <span className="font-medium text-[13px]">
        {t(value > 66 ? "micCentre" : value > 33 ? "micBetween" : "micEdge")}
      </span>
    </div>
  );
}
