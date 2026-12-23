"use client";

import {
  ArrowDownToLine,
  Ellipsis,
  Loader,
  Mic,
  Pause,
  Play,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { useToast } from "@/components/toast";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SpeedChips, useSpeedFormat } from "@/features/song/speed-chips";
import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";
import { Progress } from "./progress";
import type { Scale, Sheet } from "./sheet";
import { usePlayerState } from "./use-player";

export const barButton =
  "relative inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 font-medium text-muted-foreground text-sm outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring aria-expanded:bg-surface-2 aria-expanded:text-foreground disabled:pointer-events-none disabled:opacity-40";

/** Everything needed while playing, in one row at the bottom of the screen. */
export function PlayerBar({
  player,
  sheet,
  time,
  parts,
  views,
  guitar,
  more,
  away,
  onReturn,
  preview,
}: {
  player: SongPlayer;
  sheet: Sheet;
  time: Scale;
  /** The part chooser; none when there is nothing to choose. */
  parts: React.ReactNode;
  views: React.ReactNode;
  /** The live guitar, while it is on. */
  guitar: React.ReactNode;
  /** What «⋯» opens. */
  more: React.ReactNode;
  /** The song went on out of sight. */
  away: boolean;
  onReturn: () => void;
  /** Inside the editor: above its own bar. */
  preview: boolean;
}) {
  const t = useTranslations("player");
  const formatSpeed = useSpeedFormat();
  const toast = useToast();
  const playing = usePlayerState(player, (state) => state.playing);
  const loading = usePlayerState(player, (state) => state.loading);
  const listening = usePlayerState(player, (state) => state.source === "mic");
  const speed = usePlayerState(player, (state) => state.speed);
  const empty = sheet.bars === 0;

  const listen = () =>
    void player.listen(!listening).catch((error: unknown) => {
      const code =
        error instanceof Error && "code" in error ? String(error.code) : "";
      toast(
        t(code === "permission-denied" ? "micDenied" : "micFailed"),
        "error",
      );
    });

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 z-30 flex flex-col items-center gap-2 md:px-6 print:hidden",
        preview
          ? "bottom-[calc(9.25rem+env(safe-area-inset-bottom))] md:bottom-22"
          : "bottom-0 md:bottom-5",
      )}
    >
      {/* The song fades out under the floating bar instead of showing in the gap below it. */}
      {!preview && (
        <div className="-z-10 absolute inset-x-0 -bottom-5 h-28 bg-linear-to-t from-45% from-background to-transparent max-md:hidden" />
      )}
      {away ? (
        <button
          type="button"
          onClick={onReturn}
          className="fade-in-0 slide-in-from-bottom-2 pointer-events-auto flex h-10 animate-in items-center gap-1.5 rounded-full bg-foreground px-4 font-medium text-background text-sm shadow-lg outline-none focus-visible:ring-3 focus-visible:ring-ring motion-reduce:animate-none"
        >
          <ArrowDownToLine className="size-4" />
          {t("return")}
        </button>
      ) : (
        listening && <HeardLine player={player} />
      )}
      {guitar}
      <div
        className={cn(
          "pointer-events-auto grid w-full max-w-5xl grid-cols-[1fr_auto_1fr] items-center gap-x-1 border-border border-t bg-popover/92 px-3 pt-0.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur-xl md:flex md:rounded-full md:border md:px-2 md:py-1.5 md:shadow-lg",
          preview &&
            "rounded-3xl border pb-1.5 max-md:w-[calc(100%-1.5rem)] md:max-w-2xl",
        )}
      >
        <Progress
          player={player}
          sheet={sheet}
          time={time}
          className="col-span-3 max-md:-mb-0.5 md:order-3 md:mx-2 md:min-w-0 md:flex-1"
        />
        <div className="flex min-w-0 items-center md:contents">
          <div className="min-w-0 md:order-1">{parts}</div>
          <div className="hidden md:order-1 md:block">{views}</div>
          <button
            type="button"
            aria-pressed={listening}
            aria-label={t("listen")}
            title={t("listen")}
            disabled={empty}
            onClick={listen}
            className={cn(
              barButton,
              "max-md:ml-auto md:order-4",
              listening &&
                "bg-primary/20 text-chord hover:bg-primary/25 hover:text-chord",
            )}
          >
            <Mic className="size-5" />
          </button>
        </div>
        <button
          type="button"
          disabled={empty}
          aria-label={playing || loading ? t("pause") : t("play")}
          onClick={() => player.toggle()}
          className="mx-1 flex size-13 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-[background-color,scale] hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring active:scale-95 disabled:opacity-40 md:order-2 md:size-12"
        >
          {loading ? (
            <Loader className="size-5 animate-spin" />
          ) : playing ? (
            <Pause className="size-5.5 fill-current" strokeWidth={0} />
          ) : (
            <Play className="ml-0.5 size-5.5 fill-current" />
          )}
        </button>
        <div className="flex items-center md:contents">
          <Popover>
            <PopoverTrigger
              aria-label={t("speed", { speed: formatSpeed(speed) })}
              className={cn(
                barButton,
                "tabular-nums md:order-5",
                speed !== 1 && "text-chord",
              )}
            >
              {formatSpeed(speed)}
            </PopoverTrigger>
            <PopoverContent
              aria-label={t("speed", { speed: formatSpeed(speed) })}
              side="top"
              sideOffset={12}
              className="w-auto rounded-full p-1"
            >
              <SpeedChips
                speed={speed}
                onChange={(next) => player.setSpeed(next)}
                className="border-0 bg-transparent p-0"
              />
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger
              aria-label={t("more")}
              className={cn(barButton, "max-md:ml-auto md:order-6")}
            >
              <Ellipsis className="size-5" />
            </PopoverTrigger>
            <PopoverContent
              aria-label={t("more")}
              side="top"
              align="end"
              sideOffset={12}
              className="max-h-[min(var(--available-height),38rem)] w-[min(21rem,calc(100vw-1.5rem))] gap-0 p-2"
            >
              {more}
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  );
}

/** One quiet line while the song follows the guitar: what it heard and what it waits for. */
function HeardLine({ player }: { player: SongPlayer }) {
  const t = useTranslations("player");
  const heard = usePlayerState(player, (state) => state.heard);
  const waits = heard?.status !== "following";
  const text =
    !heard || heard.status === "silent"
      ? t("micReady")
      : heard.status === "lost"
        ? t("micLost")
        : heard.status === "waiting"
          ? heard.next
            ? t("micWaits", { chord: heard.next })
            : t("micReady")
          : null;
  return (
    <p
      aria-live="polite"
      className="flex h-9 items-center gap-2 rounded-full border border-border bg-popover/92 px-4 text-muted-foreground text-sm shadow-lg backdrop-blur-xl"
    >
      <span
        aria-hidden
        className={cn(
          "size-2 rounded-full transition-colors",
          waits ? "bg-muted-foreground/50" : "bg-tune-in",
        )}
      />
      {text ?? t("micHears")}
      {heard?.chord && (
        <span className="font-semibold text-foreground">{heard.chord}</span>
      )}
    </p>
  );
}
