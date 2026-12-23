"use client";

import { CHORDS_TRACK } from "@chordtune/audio";
import type { SongPart } from "@chordtune/chord-sheet";
import {
  ChevronDown,
  Drum,
  Guitar,
  KeyboardMusic,
  type LucideIcon,
  MicVocal,
  Music,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useTranslations } from "next-intl";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";

import type { SongPlayer } from "./engine";
import { barButton } from "./player-bar";
import { usePlayerState } from "./use-player";

const ICONS: Record<SongPart["instrument"], LucideIcon> = {
  guitar: Guitar,
  bass: Guitar,
  drums: Drum,
  piano: KeyboardMusic,
  vocals: MicVocal,
  other: Music,
};

export type PresetChoice = { id: string; name: string };

type Entry = {
  id: string;
  name: string;
  icon: LucideIcon;
  /** Heard unless the listener says otherwise. */
  on: boolean;
  volume: number;
  preset: string | null;
  presets: PresetChoice[];
};

/** «Гитара ▾»: which part is on the screen, and the mixer of all of them. */
export function PartMenu({
  parts,
  selected,
  onSelect,
  player,
  presetsOf,
}: {
  parts: readonly SongPart[];
  /** Id of a part, or `chords`. */
  selected: string;
  onSelect: (id: string) => void;
  player: SongPlayer;
  presetsOf: (part: SongPart) => PresetChoice[];
}) {
  const t = useTranslations("player");
  const tracks = usePlayerState(player, (state) => state.tracks);
  const entries: Entry[] = [
    {
      id: CHORDS_TRACK,
      name: t("strumming"),
      icon: Guitar,
      on: false,
      volume: 1,
      preset: null,
      presets: [],
    },
    ...parts.map((part) => ({
      id: part.id,
      name: part.name,
      icon: ICONS[part.instrument],
      on: true,
      volume: part.volume,
      preset: part.preset,
      presets: presetsOf(part),
    })),
  ];
  const current = entries.find(({ id }) => id === selected) ?? entries[0]!;
  const soloed = entries.some(({ id }) => tracks[id]?.solo);
  const heard = ({ id, on }: Entry) =>
    soloed ? Boolean(tracks[id]?.solo) : !(tracks[id]?.muted ?? !on);

  return (
    <Popover>
      <PopoverTrigger
        aria-label={t("part", { name: current.name })}
        className={cn(
          barButton,
          "min-w-0 max-w-full shrink pl-3 text-foreground md:max-w-44",
        )}
      >
        <span className="truncate">{current.name}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 opacity-60" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={12}
        className="max-h-[min(var(--available-height),30rem)] w-[min(20rem,calc(100vw-1.5rem))] gap-0.5 p-1.5"
      >
        {entries.map((entry) => {
          const active = entry.id === current.id;
          const on = heard(entry);
          const Icon = entry.icon;
          const track = tracks[entry.id];
          return (
            <div
              key={entry.id}
              className={cn("rounded-xl", active && "bg-surface-2/70")}
            >
              <div className="flex items-center">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(entry.id)}
                  className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl pl-3 text-left font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <Icon
                    aria-hidden
                    className={cn(
                      "size-4.5 shrink-0",
                      active ? "text-chord" : "text-muted-foreground",
                    )}
                  />
                  <span className={cn("truncate", !on && "opacity-50")}>
                    {entry.name}
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={!on}
                  aria-label={t(on ? "mute" : "unmute", { name: entry.name })}
                  onClick={() =>
                    player.setTrack(entry.id, { muted: on, solo: false })
                  }
                  className={cn(barButton, "px-0", !on && "opacity-50")}
                >
                  {on ? (
                    <Volume2 className="size-4.5" />
                  ) : (
                    <VolumeX className="size-4.5" />
                  )}
                </button>
              </div>
              {active && (
                <div className="flex flex-col gap-1.5 px-3 pb-2.5">
                  <div className="flex items-center gap-3">
                    <Slider
                      aria-label={t("volume")}
                      value={[(track?.volume ?? entry.volume) * 100]}
                      onValueChange={(value) =>
                        player.setTrack(entry.id, {
                          volume:
                            (Array.isArray(value) ? value[0] : value) / 100,
                        })
                      }
                    />
                    <button
                      type="button"
                      aria-pressed={Boolean(track?.solo)}
                      onClick={() =>
                        player.setTrack(entry.id, {
                          solo: !track?.solo,
                          muted: false,
                        })
                      }
                      className={cn(
                        "h-8 shrink-0 rounded-full px-3 font-medium text-xs outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
                        track?.solo
                          ? "bg-primary text-primary-foreground"
                          : "bg-background/60 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t("solo")}
                    </button>
                  </div>
                  {entry.presets.length > 0 && (
                    <label className="flex items-center justify-between gap-3 text-muted-foreground text-xs">
                      {t("preset")}
                      <select
                        value={track?.preset ?? entry.preset ?? ""}
                        onChange={(event) =>
                          player.setTrack(entry.id, {
                            preset: event.target.value || null,
                          })
                        }
                        className="h-8 min-w-0 max-w-44 cursor-pointer truncate rounded-full bg-background/60 px-2.5 font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring"
                      >
                        <option value="">{t("presetNone")}</option>
                        {entry.presets.map(({ id, name }) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
