"use client";

import type { FxSlot } from "@chordtune/audio";
import { GuitarElectric, Plus, Volume2 } from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { tapHaptic } from "@/lib/haptics";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { DeviceArt } from "./device-art";
import { useDeviceText } from "./device-text";
import { LevelBar } from "./meter";
import { toneActions } from "./tone-store";

/** What is open under the strip: a device by its id, or one of the two ends of the cable. */
export type OpenPart = "input" | "output" | (string & {});

const LONG_PRESS_MS = 260;
const MOUSE_DRAG_PX = 6;
const TOUCH_SCROLL_PX = 10;

/** The whole signal path, left to right: guitar, devices, speakers. */
export function ChainStrip({
  devices,
  open,
  onOpen,
  onAdd,
}: {
  devices: readonly FxSlot[];
  open: OpenPart;
  onOpen: (part: OpenPart) => void;
  onAdd: () => void;
}) {
  const t = useTranslations("processor");
  // While a device is carried the new order is only shown; the sound changes when it is put down.
  const [order, setOrder] = useState<string[] | null>(null);
  const byId = new Map(devices.map((slot) => [slot.id, slot]));
  const ids = order ?? devices.map(({ id }) => id);
  const scroller = useRef<HTMLDivElement>(null);
  const carried = useRef<string[] | null>(null);
  const reorder = (next: string[]) => {
    carried.current = next;
    setOrder(next);
  };
  const putDown = () => {
    if (carried.current) toneActions.order(carried.current);
    carried.current = null;
    setOrder(null);
  };

  // A finger that holds a device must not scroll the strip; only a non-passive listener may say so.
  useEffect(() => {
    const node = scroller.current;
    const hold = (event: TouchEvent) => {
      if (carried.current && event.cancelable) event.preventDefault();
    };
    node?.addEventListener("touchmove", hold, { passive: false });
    return () => node?.removeEventListener("touchmove", hold);
  }, []);

  // Keeps the open device in sight when it was opened or moved from somewhere else.
  const place = devices.findIndex(({ id }) => id === open);
  useEffect(() => {
    if (place < 0) return;
    scroller.current
      ?.querySelector(`[data-slot-id="${CSS.escape(open)}"]`)
      ?.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: "smooth",
      });
  }, [open, place]);

  return (
    <div
      ref={scroller}
      className="relative flex items-stretch overflow-x-auto overscroll-x-contain rounded-[1.75rem] border border-border bg-surface [scrollbar-width:none]"
    >
      <End
        side="input"
        label={t("input")}
        active={open === "input"}
        onOpen={() => onOpen("input")}
      />
      <Cable />
      <Reorder.Group
        as="div"
        axis="x"
        values={ids}
        onReorder={reorder}
        className="flex items-end gap-3 px-1 py-3 md:py-4"
      >
        {ids.map((id) => {
          const slot = byId.get(id);
          return (
            slot && (
              <Device
                key={id}
                slot={slot}
                active={open === id}
                onOpen={() => onOpen(id)}
                onLift={() => reorder(ids)}
                onPut={putDown}
              />
            )
          );
        })}
        <button
          type="button"
          aria-label={t("add")}
          title={t("add")}
          onClick={onAdd}
          className="relative mb-6 grid h-26 w-14 shrink-0 place-items-center rounded-2xl border-2 border-foreground/15 border-dashed text-muted-foreground outline-none transition-colors hover:border-foreground/30 hover:text-foreground before:absolute before:-left-3.5 before:h-1 before:w-3 before:bg-foreground/20 focus-visible:ring-3 focus-visible:ring-ring md:h-28"
        >
          <Plus className="size-6" />
        </button>
      </Reorder.Group>
      <Cable />
      <End
        side="output"
        label={t("output")}
        active={open === "output"}
        onOpen={() => onOpen("output")}
      />
    </div>
  );
}

const cableClass = "h-1 bg-foreground/20";

/** Runs from the socket to the first device and from the last one to the speakers. */
function Cable() {
  return (
    <span aria-hidden className="min-w-3 flex-1 pt-18">
      <span className={cn("block", cableClass)} />
    </span>
  );
}

/** An end of the cable stays at its edge while the devices scroll between them. */
function End({
  side,
  label,
  active,
  onOpen,
}: {
  side: "input" | "output";
  label: string;
  active: boolean;
  onOpen: () => void;
}) {
  const Icon = side === "input" ? GuitarElectric : Volume2;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onOpen}
      className={cn(
        "sticky z-10 flex w-15 shrink-0 flex-col items-center gap-2 bg-surface py-4 font-medium text-[11px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset md:w-18 md:text-xs",
        // Devices fade out under the end instead of being cut by it.
        "before:pointer-events-none before:absolute before:inset-y-0 before:w-4 before:from-surface before:to-transparent",
        side === "input"
          ? "left-0 before:left-full before:bg-linear-to-r"
          : "right-0 before:right-full before:bg-linear-to-l",
        active && "text-foreground",
      )}
    >
      <Icon className={cn("size-5", active && "text-chord")} />
      <LevelBar side={side} className="min-h-0 flex-1" />
      <span className="h-4 leading-4">{label}</span>
    </button>
  );
}

function Device({
  slot,
  active,
  onOpen,
  onLift,
  onPut,
}: {
  slot: FxSlot;
  active: boolean;
  onOpen: () => void;
  onLift: () => void;
  onPut: () => void;
}) {
  const t = useTranslations("processor");
  const text = useDeviceText();
  const controls = useDragControls();
  const press = useRef<{
    x: number;
    y: number;
    timer?: ReturnType<typeof setTimeout>;
  } | null>(null);
  /** The click that ends a drag is not a click. */
  const dragged = useRef(false);
  const [lifted, setLifted] = useState(false);
  const title = text.title(slot);
  const name = text.device(slot.type);

  const letGo = () => {
    clearTimeout(press.current?.timer);
    press.current = null;
  };
  const lift = (event: PointerEvent) => {
    letGo();
    dragged.current = true;
    tapHaptic();
    setLifted(true);
    onLift();
    controls.start(event);
    // On the window: the pointer may be let go outside of the strip.
    const put = () => {
      window.removeEventListener("pointerup", put);
      window.removeEventListener("pointercancel", put);
      setLifted(false);
      onPut();
    };
    window.addEventListener("pointerup", put);
    window.addEventListener("pointercancel", put);
  };
  useEffect(() => () => clearTimeout(press.current?.timer), []);

  return (
    <Reorder.Item
      as="div"
      value={slot.id}
      data-slot-id={slot.id}
      dragListener={false}
      dragControls={controls}
      transition={spring.soft}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        dragged.current = false;
        const { nativeEvent } = event;
        press.current = { x: event.clientX, y: event.clientY };
        // A finger has to stay a moment first, or the strip could not be scrolled.
        if (event.pointerType !== "mouse") {
          press.current.timer = setTimeout(
            () => lift(nativeEvent),
            LONG_PRESS_MS,
          );
        }
      }}
      onPointerMove={(event) => {
        const from = press.current;
        if (!from) return;
        const moved = Math.hypot(
          event.clientX - from.x,
          event.clientY - from.y,
        );
        if (event.pointerType === "mouse") {
          if (moved > MOUSE_DRAG_PX) lift(event.nativeEvent);
        } else if (moved > TOUCH_SCROLL_PX) {
          letGo();
        }
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onClickCapture={(event) => {
        if (dragged.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onContextMenu={(event) => {
        if (dragged.current || press.current) event.preventDefault();
      }}
      className={cn(
        // The piece of cable to the device before it.
        "relative flex shrink-0 select-none flex-col items-center gap-2 before:absolute before:top-14 before:-left-3 before:h-1 before:w-3 before:bg-foreground/20 first:before:-left-1 first:before:w-1",
        lifted && "z-20 cursor-grabbing before:opacity-0",
      )}
    >
      <div
        className={cn(
          "relative h-26 transition-transform duration-200 md:h-28",
          active && "-translate-y-1",
          lifted && "scale-106",
        )}
      >
        <DeviceArt slot={slot} />
        <button
          type="button"
          aria-pressed={active}
          aria-label={t("openDevice", { name: title })}
          onClick={onOpen}
          onKeyDown={(event) => {
            if (!event.altKey) return;
            const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key] as
              -1 | 1 | undefined;
            if (!by) return;
            event.preventDefault();
            toneActions.move(slot.id, by);
          }}
          className="absolute inset-x-0 top-0 bottom-8 cursor-pointer rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring"
        />
        <button
          type="button"
          role="switch"
          aria-checked={slot.enabled}
          aria-label={title}
          title={t(slot.enabled ? "turnOff" : "turnOn")}
          onClick={() => toneActions.enabled(slot.id, !slot.enabled)}
          className="absolute inset-x-0 bottom-0 h-8 cursor-pointer rounded-b-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring"
        />
      </div>
      <span
        className={cn(
          "h-4 max-w-28 truncate text-[11px] text-muted-foreground leading-4 transition-colors md:text-xs",
          active && "font-semibold text-foreground",
          !slot.enabled && "opacity-60",
        )}
      >
        {slot.type === "amp" || slot.type === "cabinet" ? title : name}
      </span>
    </Reorder.Item>
  );
}
