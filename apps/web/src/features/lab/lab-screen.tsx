"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Loader, Pause, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ownsSpaceKey } from "@/features/player/keys";
import { usePlayerState, useSongPlayer } from "@/features/player/use-player";
import { useWakeLock } from "@/features/player/use-wake-lock";
import { Link } from "@/i18n/navigation";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import { ChangeView } from "./change-view";
import { CircleView } from "./circle";
import { DEMO_ID, DEMO_SONG } from "./demo-song";
import { FINGER_FILL } from "./finger-fill";
import { FINGERS } from "./fingers";
import { type LabSong, labSong, type LabSource } from "./lab-song";
import { RiverView } from "./river";
import { ScoreView } from "./score";
import { LAB_VIEWS, type LabView } from "./views";
import { WordsView } from "./words-view";

/** Which picture and which song, kept in the address so a try can be shared. */
function readAddress(): { view: LabView; song: string } {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") as LabView | null;
  return {
    view: view && LAB_VIEWS.includes(view) ? view : "river",
    song: params.get("song") ?? DEMO_ID,
  };
}

/** New ways to see a song, all on one clock. */
export function LabScreen() {
  const t = useTranslations("lab");
  const trpc = useTRPC();
  const [view, setView] = useState<LabView>("river");
  const [id, setId] = useState(DEMO_ID);
  const [strumming, setStrumming] = useState(false);
  const player = useSongPlayer();
  const playing = usePlayerState(player, (state) => state.playing);
  useWakeLock(playing);

  useEffect(() => {
    const address = readAddress();
    setView(address.view);
    setId(address.song);
  }, []);
  const go = (next: { view?: LabView; song?: string }) => {
    const params = new URLSearchParams({
      view: next.view ?? view,
      song: next.song ?? id,
    });
    window.history.replaceState(null, "", `?${params}`);
    if (next.view) {
      setView(next.view);
    }
    if (next.song && next.song !== id) {
      player.pause();
      player.seek(0);
      setId(next.song);
    }
  };

  const list = useQuery({
    ...trpc.songs.list.queryOptions(),
    retry: false,
  });
  // Songs with a band first: there is more to look at.
  const songs = [...(list.data ?? [])].sort(
    (a, b) =>
      Number(b.instruments.length > 0) - Number(a.instruments.length > 0),
  );
  const { data, isError } = useQuery({
    ...trpc.arrangements.byId.queryOptions({ id }),
    enabled: id !== DEMO_ID,
    retry: false,
  });
  const source = useMemo((): LabSource | null => {
    if (id === DEMO_ID) {
      return DEMO_SONG;
    }
    return data
      ? { ...data, title: data.song.title, artist: data.artist.name }
      : null;
  }, [id, data]);
  const song = useMemo(
    () => (source ? labSong(source, !strumming) : null),
    [source, strumming],
  );
  useEffect(() => {
    if (song) {
      player.load(song.band, song.bars, song.part);
    }
  }, [player, song]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }
      if (event.key === " " && !ownsSpaceKey(target)) {
        event.preventDefault();
        player.toggle();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const at = player.position();
        const bar = Math.floor(at + 1e-6);
        player.seek(
          event.key === "ArrowRight" ? bar + 1 : at - bar > 0.3 ? bar : bar - 1,
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player]);

  const titles: Record<string, string> = {
    [DEMO_ID]: DEMO_SONG.title,
    ...Object.fromEntries(songs.map((item) => [item.id, item.title])),
  };
  const hasPart = song !== null && (song.part !== null || strumming);

  return (
    <section
      data-player={playing ? "playing" : "idle"}
      className="fixed inset-0 z-40 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
    >
      <h1 className="sr-only">{t("title")}</h1>
      <div className="flex items-center gap-x-2 gap-y-1 px-2 pt-2 max-md:flex-wrap md:px-5 md:pt-4 low:flex-nowrap low:pt-1">
        <Link
          href="/songs"
          aria-label={t("back")}
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-surface-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-5" />
        </Link>
        <Select value={id} onValueChange={(next) => next && go({ song: next })}>
          <SelectTrigger
            aria-label={t("song")}
            className="min-w-0 max-w-64 flex-1 border-0 bg-transparent px-2 font-semibold text-base tracking-tight md:flex-none md:text-lg low:max-w-44"
          >
            <SelectValue>{titles[id] ?? "…"}</SelectValue>
          </SelectTrigger>
          <SelectContent className="w-auto max-w-[calc(100vw-1rem)]">
            {Object.entries(titles).map(([key, title]) => (
              <SelectItem key={key} value={key}>
                {title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <fieldset className="flex min-w-0 max-md:order-last max-md:basis-full max-md:justify-between md:ml-auto low:order-none low:ml-auto low:basis-auto">
          <legend className="sr-only">{t("view")}</legend>
          {LAB_VIEWS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={view === item}
              onClick={() => go({ view: item })}
              className={cn(
                "h-10 rounded-full px-2.5 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring md:px-4",
                view === item && "bg-surface-2 text-foreground",
              )}
            >
              {t(`views.${item}`)}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="relative min-h-0 overflow-hidden">
        {song && (
          <Picture key={song.id} view={view} song={song} player={player} />
        )}
        {isError && (
          <p className="p-6 text-center text-muted-foreground">
            {t("missing")}
          </p>
        )}
      </div>

      <div className="flex items-center gap-3 px-4 pt-1 pb-3 md:px-6 md:pb-5 low:pb-1">
        <PlayButton player={player} disabled={!song} />
        <p className="min-w-0 flex-1 text-pretty text-muted-foreground text-[13px] leading-snug md:text-base low:text-xs">
          {t(`about.${view}`)}
          {view === "river" && <FingerKey />}
        </p>
        {hasPart && view === "river" && (
          <button
            type="button"
            aria-pressed={strumming}
            onClick={() => setStrumming(!strumming)}
            className="h-11 shrink-0 rounded-full bg-surface-2 px-4 font-medium text-sm outline-none transition-colors hover:text-chord focus-visible:ring-3 focus-visible:ring-ring"
          >
            {t(strumming ? "strum" : "part")}
          </button>
        )}
      </div>
    </section>
  );
}

function Picture({
  view,
  song,
  player,
}: {
  view: LabView;
  song: LabSong;
  player: ReturnType<typeof useSongPlayer>;
}) {
  const t = useTranslations("lab");
  const props = { song, player, label: t(`views.${view}`) };
  switch (view) {
    case "river":
      return <RiverView {...props} />;
    case "circle":
      return <CircleView {...props} />;
    case "score":
      return <ScoreView {...props} />;
    case "change":
      return <ChangeView {...props} />;
    case "words":
      return <WordsView {...props} />;
  }
}

/** Which colour is which finger, from the index to the little one. */
function FingerKey() {
  return (
    <span aria-hidden className="ml-1 inline-flex gap-1 align-middle">
      {FINGERS.map((finger) => (
        <span
          key={finger}
          className={cn(
            "flex size-5 items-center justify-center rounded-full font-bold text-background text-xs",
            FINGER_FILL[finger],
          )}
        >
          {finger}
        </span>
      ))}
    </span>
  );
}

function PlayButton({
  player,
  disabled,
}: {
  player: ReturnType<typeof useSongPlayer>;
  disabled: boolean;
}) {
  const t = useTranslations("lab");
  const playing = usePlayerState(player, (state) => state.playing);
  const loading = usePlayerState(player, (state) => state.loading);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={t(playing || loading ? "pause" : "play")}
      onClick={() => player.toggle()}
      className="flex size-13 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-[background-color,scale] hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring active:scale-95 disabled:opacity-40 low:size-11"
    >
      {loading ? (
        <Loader className="size-5 animate-spin" />
      ) : playing ? (
        <Pause className="size-5.5 fill-current" strokeWidth={0} />
      ) : (
        <Play className="ml-0.5 size-5.5 fill-current" />
      )}
    </button>
  );
}
