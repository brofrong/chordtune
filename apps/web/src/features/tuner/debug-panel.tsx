"use client";

import type { AnalyzerDebug, TunerFrame } from "@chordtune/audio";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import type { FrameStore } from "./frame-store";

type Plot = "waveform" | "spectrum" | "partials";

/** The plots draw in their canvas's text colour, so they follow the scheme. */
const COLORS: Record<Plot, string> = {
  waveform: "text-chart-1",
  spectrum: "text-chart-3",
  partials: "text-chart-5",
};

function drawPlot(canvas: HTMLCanvasElement, plot: Plot, debug: AnalyzerDebug) {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth * ratio;
  const height = canvas.clientHeight * ratio;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.clearRect(0, 0, width, height);
  const styles = getComputedStyle(canvas);
  ctx.strokeStyle = styles.color;
  ctx.fillStyle = styles.color;
  ctx.lineWidth = 1.5 * ratio;

  if (plot !== "waveform") {
    const values = debug[plot];
    const barWidth = width / values.length;
    for (let i = 0; i < values.length; i++) {
      const barHeight = (values[i] ?? 0) * height;
      ctx.fillRect(
        i * barWidth,
        height - barHeight,
        Math.max(1, barWidth - ratio),
        barHeight,
      );
    }
    return;
  }

  const values = debug.waveform;
  const toY = (value: number) => height / 2 - value * (height / 2) * 0.9;
  ctx.beginPath();
  for (let i = 0; i < values.length; i++) {
    const x = (i / Math.max(1, values.length - 1)) * width;
    const y = toY(values[i] ?? 0);
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
}

export function DebugPanel({ store }: { store: FrameStore }) {
  const t = useTranslations("tuner.debugPanel");
  const canvases = useRef<Record<Plot, HTMLCanvasElement | null>>({
    waveform: null,
    spectrum: null,
    partials: null,
  });
  const caption = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let raf = 0;
    let pending: TunerFrame | null = null;

    const render = () => {
      raf = 0;
      const debug = pending?.debug;
      if (!pending || !debug) {
        return;
      }
      for (const plot of ["waveform", "spectrum", "partials"] as const) {
        const canvas = canvases.current[plot];
        if (canvas) {
          drawPlot(canvas, plot, debug);
        }
      }
      if (caption.current) {
        caption.current.textContent = [
          t("confidence", { value: Math.round(pending.confidence * 100) }),
          t("strongest", { value: Math.round(debug.strongestHz) }),
          t("stiffness", { value: (debug.stiffness * 1e6).toFixed(0) }),
          t("window", {
            size: Math.round(debug.windowMs),
            rate: debug.sampleRate,
          }),
        ].join(" · ");
      }
    };

    const unsubscribe = store.subscribe((frame) => {
      pending = frame;
      raf ||= requestAnimationFrame(render);
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(raf);
    };
  }, [store, t]);

  return (
    <section className="grid w-full gap-3 rounded-2xl border border-border bg-surface p-3 sm:grid-cols-3">
      {(["waveform", "spectrum", "partials"] as const).map((plot) => (
        <figure key={plot} className="flex flex-col gap-1">
          <figcaption className="text-muted-foreground text-xs">
            {t(plot)}
          </figcaption>
          <canvas
            ref={(node) => {
              canvases.current[plot] = node;
            }}
            className={cn("h-20 w-full rounded-lg bg-background", COLORS[plot])}
          />
        </figure>
      ))}
      <p
        ref={caption}
        className="text-[11px] text-muted-foreground tabular-nums sm:col-span-3"
      />
    </section>
  );
}
