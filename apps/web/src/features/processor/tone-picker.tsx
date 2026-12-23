"use client";

import { Dialog } from "@base-ui/react/dialog";
import { type PresetGroup, type Rig, type RigPreset } from "@chordtune/audio";
import { useQuery } from "@tanstack/react-query";
import { Check, ClipboardPaste, Search, Trash2, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { ArtistCover } from "@/features/songs/song-card";
import { useRouter } from "@/i18n/navigation";
import { useTRPC } from "@/lib/trpc";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

import { paintOf } from "./device-look";
import { nameMatches, PRESET_GROUPS, searchPresets } from "./preset-search";
import { GENERIC_PARTS, isGenericPart, type SongTones } from "./song-tone";
import type { Tone } from "./tone";
import { toneActions } from "./tone-store";
import { readShared } from "./tone-text";
import { useOwnTones } from "./use-own-tones";

type Tag = PresetGroup | "own" | null;
const SONGS_SHOWN = 4;

/**
 * All tones over the page, which stays bright and usable: with a phrase playing you walk down the
 * list and hear each one.
 */
export function TonePicker({
  open,
  onOpenChange,
  tone,
  song,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tone: Tone;
  song: SongTones | null;
}) {
  const t = useTranslations("processor");
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Dialog.Portal>
        <Dialog.Popup
          ref={popup}
          // On a phone the keyboard would cover the list before anybody has seen it.
          initialFocus={() =>
            window.matchMedia("(hover: none)").matches ? popup.current : true
          }
          className={cn(
            "fixed z-50 flex flex-col bg-popover text-popover-foreground shadow-2xl outline-none transition duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0",
            "inset-x-0 bottom-0 h-[72dvh] rounded-t-[1.75rem] border-border border-t data-ending-style:translate-y-10 data-starting-style:translate-y-10",
            "md:inset-x-auto md:top-0 md:right-0 md:h-full md:w-104 md:rounded-none md:border-t-0 md:border-l md:data-ending-style:translate-x-10 md:data-ending-style:translate-y-0 md:data-starting-style:translate-x-10 md:data-starting-style:translate-y-0",
          )}
        >
          <Dialog.Title className="sr-only">{t("tones")}</Dialog.Title>
          <List tone={tone} song={song} onClose={() => onOpenChange(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function List({
  tone,
  song,
  onClose,
}: {
  tone: Tone;
  song: SongTones | null;
  onClose: () => void;
}) {
  const t = useTranslations("processor");
  const locale = useLocale();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<Tag>(null);
  const { tones: own, remove } = useOwnTones();
  const found = tag === "own" ? [] : searchPresets(query, tag);
  const mine =
    tag === null || tag === "own"
      ? own.filter(({ name }) => nameMatches(name, query))
      : [];
  const searching = query.trim().length > 1;
  const songs = useSongSearch(searching && tag === null ? query : "");

  const paste = (text: string) => {
    const shared = readShared(text);
    if (!shared) return false;
    toneActions.take({
      rig: shared.rig,
      name: shared.name ?? t("sharedTone"),
      presetId: null,
      ownId: null,
    });
    toast(t("pasted"));
    return true;
  };
  const isOn = (preset: RigPreset) => !tone.name && tone.presetId === preset.id;

  return (
    <>
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-surface-2 px-4 focus-within:ring-3 focus-within:ring-ring">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            placeholder={t("search")}
            aria-label={t("search")}
            // A link or a code from a friend can be dropped right here.
            onPaste={(event) => {
              if (paste(event.clipboardData.getData("text/plain"))) {
                event.preventDefault();
              }
            }}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label={t("clear")}
              onClick={() => setQuery("")}
              className="-mr-2 grid size-8 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
            >
              <X className="size-4" />
            </button>
          )}
        </label>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("close")}
          onClick={onClose}
        >
          <X className="size-5" />
        </Button>
      </div>
      <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
        {[null, "own" as const, ...PRESET_GROUPS].map((each) => (
          <button
            key={each ?? "all"}
            type="button"
            aria-pressed={tag === each}
            onClick={() => setTag(each)}
            className={cn(
              "h-9 shrink-0 rounded-full px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
              tag === each
                ? "bg-foreground text-background"
                : "bg-surface-2 text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`groups.${each ?? "all"}`)}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {song && !searching && tag === null && (
          <ForSong song={song} isOn={isOn} />
        )}
        {songs.length > 0 && <Songs songs={songs} />}

        {(mine.length > 0 || tag === "own") && (
          <Group title={t("groups.own")}>
            {mine.map(({ id, name, rig }) => (
              <Row
                key={id}
                name={name}
                rig={rig}
                active={tone.ownId === id}
                onChoose={() =>
                  toneActions.take({ rig, name, presetId: null, ownId: id })
                }
                action={
                  <button
                    type="button"
                    aria-label={t("removeTone", { name })}
                    title={t("remove")}
                    onClick={() => remove(id)}
                    className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring"
                  >
                    <Trash2 className="size-4" />
                  </button>
                }
              />
            ))}
            {mine.length === 0 && (
              <p className="px-3 py-2 text-muted-foreground text-sm">
                {t("noOwn")}
              </p>
            )}
          </Group>
        )}

        {PRESET_GROUPS.map((group) => {
          const presets = found.filter((preset) => preset.group === group);
          return (
            presets.length > 0 && (
              <Group key={group} title={t(`groups.${group}`)}>
                {presets.map((preset) => (
                  <Row
                    key={preset.id}
                    name={preset.name[locale]}
                    about={preset.about[locale]}
                    rig={preset.rig}
                    active={isOn(preset)}
                    onChoose={() => toneActions.takePreset(preset)}
                  />
                ))}
              </Group>
            )
          );
        })}
        {found.length === 0 &&
          mine.length === 0 &&
          songs.length === 0 &&
          tag !== "own" && (
            <p className="px-3 py-6 text-center text-muted-foreground text-sm">
              {t("nothingFound")}
            </p>
          )}
        {typeof navigator !== "undefined" &&
          typeof navigator.clipboard?.readText === "function" && (
            <Button
              variant="ghost"
              className="mt-3 ml-1 text-muted-foreground"
              onClick={async () => {
                const text = await navigator.clipboard
                  .readText()
                  .catch(() => "");
                if (!paste(text)) toast(t("nothingToPaste"), "error");
              }}
            >
              <ClipboardPaste />
              {t("paste")}
            </Button>
          )}
      </div>
    </>
  );
}

function Group({
  title,
  children,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-4">
      <h3 className="px-3 pt-1 pb-1.5 font-semibold text-muted-foreground text-sm">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({
  name,
  about,
  rig,
  active,
  onChoose,
  action,
}: {
  name: string;
  about?: string;
  rig: Rig;
  active: boolean;
  onChoose: () => void;
  action?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center rounded-2xl transition-colors",
        active ? "bg-surface-2" : "hover:bg-surface-2/60",
      )}
    >
      <button
        type="button"
        aria-pressed={active}
        onClick={onChoose}
        className="flex min-h-13 min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-[15px]">{name}</span>
          {about && (
            <span className="block truncate text-muted-foreground text-xs">
              {about}
            </span>
          )}
        </span>
        <Beads rig={rig} />
        <Check
          className={cn("size-4 shrink-0 text-chord", !active && "invisible")}
        />
      </button>
      {action}
    </div>
  );
}

/** The chain at a glance: a bead in the colour of every device that is on. */
function Beads({ rig }: { rig: Rig }) {
  return (
    <span aria-hidden className="flex shrink-0 -space-x-1">
      {rig.chain
        .filter(({ type, enabled }) => enabled && type !== "output")
        .slice(0, 9)
        .map((slot) => (
          <span
            key={slot.id}
            className={cn(
              "size-3 border-2 border-popover",
              slot.type === "amp"
                ? "w-5 rounded-[5px]"
                : slot.type === "cabinet"
                  ? "rounded-[4px]"
                  : "rounded-full",
            )}
            style={{ backgroundColor: paintOf(slot).a }}
          />
        ))}
    </span>
  );
}

function ForSong({
  song,
  isOn,
}: {
  song: SongTones;
  isOn: (preset: RigPreset) => boolean;
}) {
  const t = useTranslations("processor");
  const locale = useLocale();
  const router = useRouter();
  const parts =
    song.parts.length > 0
      ? song.parts
      : GENERIC_PARTS.map((id) => ({ id, name: t(`parts.${id}`) }));
  return (
    <Group title={t("forSong", { title: song.title })}>
      <div className="flex gap-1.5 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
        {parts.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={song.part === id}
            onClick={() =>
              router.replace(
                { pathname: "/processor", query: { song: song.id, part: id } },
                { scroll: false },
              )
            }
            className={cn(
              "h-9 shrink-0 rounded-full border px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
              song.part === id
                ? "border-chord/60 text-chord"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {isGenericPart(id) ? t(`parts.${id}`) : name}
          </button>
        ))}
      </div>
      {song.suggestions.map(({ preset, reason }) => (
        <Row
          key={preset.id}
          name={preset.name[locale]}
          about={
            reason === "instrument"
              ? preset.about[locale]
              : t(`reason.${reason}`)
          }
          rig={preset.rig}
          active={isOn(preset)}
          onChoose={() => toneActions.takePreset(preset, song.tempo)}
        />
      ))}
    </Group>
  );
}

function useSongSearch(query: string) {
  const trpc = useTRPC();
  const q = useDebouncedValue(query.trim(), 250);
  const { data } = useQuery({
    ...trpc.songs.search.queryOptions({ q }),
    enabled: q.length > 1,
  });
  return query ? (data?.items.slice(0, SONGS_SHOWN) ?? []) : [];
}

/** Songs of the site for the same words: choosing one brings the tones that suit it. */
function Songs({ songs }: { songs: ReturnType<typeof useSongSearch> }) {
  const t = useTranslations("processor");
  const router = useRouter();
  return (
    <Group title={t("songs")}>
      {songs.map((song) => (
        <button
          key={song.id}
          type="button"
          onClick={() => {
            router.replace(
              { pathname: "/processor", query: { song: song.id } },
              { scroll: false },
            );
          }}
          className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left outline-none transition-colors hover:bg-surface-2/60 focus-visible:ring-3 focus-visible:ring-ring"
        >
          <ArtistCover
            artist={song.artist}
            picture={song.artistPictureSmallUrl}
            className="size-10 rounded-xl text-xs"
          />
          <span className="min-w-0">
            <span className="block truncate font-medium text-[15px]">
              {song.title}
            </span>
            <span className="block truncate text-muted-foreground text-xs">
              {song.artist}
            </span>
          </span>
        </button>
      ))}
    </Group>
  );
}
