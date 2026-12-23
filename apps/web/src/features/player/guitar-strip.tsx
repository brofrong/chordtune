"use client";

import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { setMuted, setVolume } from "@/features/processor/live-rig";
import { LevelBar } from "@/features/processor/meter";
import { Notice } from "@/features/processor/notice";
import { TunerIcon } from "@/features/processor/tuner-icon";
import { TunerSheet } from "@/features/processor/tuner-sheet";
import { useLiveState } from "@/features/processor/use-live";
import { processorHref } from "@/features/processor/use-live-rig";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";
import type { PlayAlong } from "./play-along";

const round =
  "flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring";

/** The live guitar over the player: how loud it comes in, its tone, the tuner and off. */
export function GuitarStrip({
  guitar,
  player,
}: {
  guitar: PlayAlong;
  player: SongPlayer;
}) {
  const t = useTranslations("player");
  const tGuitar = useTranslations("processor");
  const { input, muted } = useLiveState();
  const [tuning, setTuning] = useState(false);
  const followed = useRef(false);

  const tune = (open: boolean) => {
    setTuning(open);
    // Strings being tuned are not the song.
    const { source, playing } = player.getState();
    if (open) {
      followed.current = source === "mic" && playing;
      if (followed.current) {
        player.pause();
      }
    } else if (followed.current && source === "mic") {
      followed.current = false;
      void player.play().catch(() => {});
    }
  };

  return (
    <div className="fade-in-0 slide-in-from-bottom-2 pointer-events-auto flex w-full max-w-md animate-in flex-col items-center gap-2 px-3 motion-reduce:animate-none">
      <div className="w-full">
        <Notice />
      </div>
      <div className="flex h-12 max-w-full items-center rounded-full border border-border bg-popover/92 px-0.5 shadow-lg backdrop-blur-xl">
        {input === "starting" ? (
          <span
            role="status"
            className="flex items-center gap-2 px-3.5 text-muted-foreground text-sm"
          >
            <Loader2 aria-hidden className="size-4 animate-spin" />
            {tGuitar("starting")}
          </span>
        ) : (
          <>
            {muted ? (
              <button
                type="button"
                aria-label={tGuitar("unmute")}
                title={tGuitar("unmute")}
                onClick={() => setMuted(false)}
                className={cn(round, "text-destructive hover:text-destructive")}
              >
                <VolumeX className="size-5" />
              </button>
            ) : (
              <LevelBar side="input" className="mr-2 ml-4 h-6 shrink-0" />
            )}
            <TonePick guitar={guitar} />
            <button
              type="button"
              aria-label={tGuitar("tuner")}
              title={tGuitar("tuner")}
              onClick={() => tune(true)}
              className={round}
            >
              <TunerIcon className="size-5" />
            </button>
          </>
        )}
        <button
          type="button"
          aria-label={t("guitarOff")}
          title={t("guitarOff")}
          onClick={guitar.stop}
          className={round}
        >
          <X className="size-5" />
        </button>
      </div>
      <TunerSheet open={tuning} onOpenChange={tune} />
    </div>
  );
}

function TonePick({ guitar }: { guitar: PlayAlong }) {
  const t = useTranslations("player");
  const tGuitar = useTranslations("processor");
  const locale = useLocale();
  const { tone, choices, processor } = guitar;
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${tGuitar("chooseTone")}: ${tone.name}`}
        className="flex h-11 min-w-0 items-center gap-1 rounded-full px-2.5 font-medium text-sm outline-none transition-colors hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring aria-expanded:bg-surface-2"
      >
        <span className="truncate">{tone.name}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 opacity-60" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={12}
        className="w-[min(18rem,calc(100vw-1.5rem))] gap-0.5 p-1.5"
      >
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            aria-pressed={choice.id === tone.id}
            onClick={() => guitar.take(choice)}
            className={cn(
              "flex h-11 shrink-0 items-center rounded-xl px-3 text-left font-medium outline-none transition-colors hover:bg-surface-2/50 focus-visible:ring-3 focus-visible:ring-ring",
              choice.id === tone.id && "bg-surface-2/70 text-chord",
            )}
          >
            <span className="truncate">
              {"preset" in choice ? choice.preset.name[locale] : choice.name}
            </span>
          </button>
        ))}
        <GuitarVolume className="px-3" />
        <Link
          href={processorHref(processor, processor.part)}
          className="flex h-11 shrink-0 items-center justify-between rounded-xl px-3 font-medium outline-none hover:bg-surface-2/50 focus-visible:ring-3 focus-visible:ring-ring"
        >
          {t("ownTone")}
          <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
        </Link>
      </PopoverContent>
    </Popover>
  );
}

/** How loud the guitar is over the band. */
export function GuitarVolume({ className }: { className?: string }) {
  const t = useTranslations("player");
  const { volume } = useLiveState();
  return (
    <div className={cn("flex h-11 shrink-0 items-center gap-3", className)}>
      <Volume2 aria-hidden className="size-4.5 text-muted-foreground" />
      <Slider
        aria-label={t("guitarVolume")}
        value={[volume * 100]}
        onValueChange={(value) =>
          setVolume((Array.isArray(value) ? value[0] : value) / 100)
        }
      />
    </div>
  );
}
