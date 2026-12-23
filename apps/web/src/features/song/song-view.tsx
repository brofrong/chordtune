"use client";

import {
  capoHints,
  CHORDS_TRACK,
  eventSeconds,
  RIG_PRESETS,
  voicingFor,
} from "@chordtune/audio";
import {
  chordKey,
  chordList,
  chordSpellings,
  isScoreDraft,
  parse,
  type Shape,
  simplifySong,
  type SongPart,
  timeline,
  withCapo,
} from "@chordtune/chord-sheet";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useToast } from "@/components/toast";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { useSession } from "@/features/auth/use-session";
import { ChordCard } from "@/features/chords/chord-card";
import { useChordBrowser } from "@/features/chords/chord-panel";
import { useOfflineHooks } from "@/features/library/use-offline-hooks";
import { useOfflineSong } from "@/features/library/use-offline-song";
import { GuitarStrip } from "@/features/player/guitar-strip";
import { chordScore, partScore } from "@/features/player/ink";
import { ownsSpaceKey } from "@/features/player/keys";
import { MoreMenu, SongInfo, SongMenu } from "@/features/player/more-menu";
import { NeckView } from "@/features/player/neck-view";
import { PartMenu } from "@/features/player/part-menu";
import { movedParts, shownPart } from "@/features/player/parts";
import { usePlayAlong } from "@/features/player/play-along";
import { PlayerBar } from "@/features/player/player-bar";
import { ShapeRail } from "@/features/player/shape-rail";
import { nearestStart, songSheet } from "@/features/player/sheet";
import { SheetView } from "@/features/player/sheet-view";
import { usePlayerState, useSongPlayer } from "@/features/player/use-player";
import { usePointer } from "@/features/player/use-pointer";
import { usePrintLight } from "@/features/player/use-print-light";
import { useReading } from "@/features/player/use-reading";
import { useRigs } from "@/features/player/use-rigs";
import { useWakeLock } from "@/features/player/use-wake-lock";
import { VideoBox } from "@/features/player/video-box";
import { ViewSwitch } from "@/features/player/view-switch";
import type { PlayerView } from "@/features/player/views";
import {
  DEFAULT_BPM,
  shapePlayback,
  songSound,
} from "@/features/rhythm/playback";
import { RhythmStrip } from "@/features/rhythm/rhythm-strip";
import { useStrumPlayer } from "@/features/rhythm/use-strum-player";
import { Link, useRouter } from "@/i18n/navigation";
import { API_URL } from "@/lib/api";
import { type ArrangementView, useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import { CapoPicker } from "./capo-picker";
import { DeleteSheet } from "./delete-sheet";
import { artistHref, isCapacitor } from "./links";
import { useSongSettings } from "./song-settings";
import { useSongActions } from "./use-song-actions";

/** The song and its player in one: the text by bars, and a bar with everything to play it. */
export function SongView({
  arrangement,
  preview = false,
}: {
  arrangement: ArrangementView;
  /** Shown inside the editor: no header, actions or counting; the bar sits above the editor's. */
  preview?: boolean;
}) {
  const t = useTranslations("song");
  const tPlayer = useTranslations("player");
  const tTuner = useTranslations("tuner");
  const locale = useLocale() === "ru" ? "ru" : "en";
  const toast = useToast();
  const trpc = useTRPC();
  const session = useSession();
  const offline = useOfflineHooks();
  const actions = useSongActions(
    arrangement,
    preview ? { preview: true, online: false } : offline,
  );
  const copy = useOfflineSong(arrangement, { preview });
  const isAuthor =
    !preview &&
    Boolean(arrangement.author) &&
    session.data?.user.id === arrangement.author?.id;

  const [saved, updateSettings] = useSongSettings(arrangement.id);
  // The editor shows the author's version, whatever this device chose for the song.
  const [draftView, setDraftView] = useState<Partial<typeof saved>>({});
  const settings = preview
    ? {
        ...saved,
        capo: null,
        transpose: 0,
        simple: false,
        view: null,
        part: null,
        ...draftView,
      }
    : saved;
  const change = (patch: Partial<typeof saved>) =>
    preview
      ? setDraftView((current) => ({ ...current, ...patch }))
      : updateSettings(patch);
  const reading = useReading();

  // The song as the listener wants it: easier, capo, key.
  const doc = useMemo(
    () => parse(arrangement.content).doc,
    [arrangement.content],
  );
  const bpm = arrangement.tempo ?? DEFAULT_BPM;
  const sound = useMemo(() => songSound(arrangement), [arrangement]);
  const authorCapo = arrangement.capo ?? 0;
  const { simple } = settings;
  const written = useMemo(() => {
    const { rhythms, parts, tempo } = arrangement;
    const song = { doc, rhythms, capo: authorCapo };
    return simple
      ? simplifySong({ ...song, parts, tempo, strings: sound.tuning.strings })
      : song;
  }, [simple, doc, arrangement, authorCapo, sound.tuning.strings]);
  const { rhythms } = written;
  // What is on the screen: a part of the band, or the chords with their rhythm.
  const partId = shownPart(arrangement.parts, settings.part);
  // A bass and keys play without a capo: over their part stand the chords that sound.
  const noCapo = arrangement.parts.some(
    ({ id, instrument }) =>
      id === partId && (instrument === "bass" || instrument === "piano"),
  );
  const capo = noCapo ? 0 : (settings.capo ?? written.capo);
  const { transpose } = settings;
  const view = useMemo(
    () =>
      withCapo(
        written.doc,
        sound.tuning.strings,
        written.capo + transpose,
        capo,
      ).doc,
    [written, sound.tuning.strings, transpose, capo],
  );
  const parts = useMemo(
    () => movedParts(arrangement.parts, { authorCapo, capo, transpose }),
    [arrangement.parts, authorCapo, capo, transpose],
  );
  // The author's shapes only fit the chords they were written for.
  const viewSound = useMemo(
    () => ({
      ...sound,
      capo,
      voicings:
        !simple && capo === authorCapo + transpose ? sound.voicings : {},
    }),
    [sound, capo, authorCapo, transpose, simple],
  );

  const events = useMemo(() => timeline(view, rhythms), [view, rhythms]);
  const sheet = useMemo(() => songSheet(view, rhythms), [view, rhythms]);
  const time = useMemo(
    () => ({
      bars: [0, ...events.map(({ start, length }) => start + length)],
      values: [0, ...eventSeconds(events, rhythms, bpm).map(({ end }) => end)],
    }),
    [events, rhythms, bpm],
  );

  const part = parts.find(({ id }) => id === partId) ?? null;
  const strum = useMemo(
    () => chordScore(events, rhythms, bpm, viewSound),
    [events, rhythms, bpm, viewSound],
  );
  const score = useMemo(() => (part ? partScore(part) : null), [part]);
  const views: PlayerView[] = [
    "text",
    // Without a band the tabs of the author already stand in the text.
    ...(parts.length > 0 ? (["tabs"] as const) : []),
    ...(sheet.bars > 0 ? (["neck"] as const) : []),
  ];
  const wanted = settings.view ?? (parts.length > 0 ? "tabs" : "text");
  const shown = views.includes(wanted) ? wanted : "text";

  const player = useSongPlayer();
  const playing = usePlayerState(player, (state) => state.playing);
  const finished = usePlayerState(player, (state) => state.finished);
  const onVideo = usePlayerState(player, (state) => state.source === "video");
  const onRecording = usePlayerState(
    player,
    ({ source }) => source === "video" || source === "stems",
  );
  useWakeLock(playing);
  usePrintLight();

  const recording = arrangement.recording;
  const timed = (recording?.barStarts.length ?? 0) > 1;
  const recordingTime = useMemo(() => {
    const values = recording?.barStarts ?? [];
    return { bars: values.map((_, bar) => bar), values };
  }, [recording]);
  const transcription = recording?.transcriptionId ?? "";
  // Only the one who gave the recording may hear its instruments; the app has no cookie for them.
  const { data: stemNames } = useQuery({
    ...trpc.transcriptions.byId.queryOptions({ id: transcription }),
    enabled: isAuthor && timed && transcription !== "" && !isCapacitor,
    retry: false,
    select: ({ draft }) => (isScoreDraft(draft) ? draft.stems : {}),
  });
  const stems = useMemo(() => {
    const names = Object.entries(stemNames ?? {});
    return names.length > 0
      ? Object.fromEntries(
          names.map(([name, file]) => [
            name,
            `${API_URL}/transcriptions/${transcription}/stems/${file}`,
          ]),
        )
      : undefined;
  }, [stemNames, transcription]);
  const rigs = useRigs();
  const rememberTone = useCallback(
    (of: string, tone: string) =>
      updateSettings(({ tones }) => ({ tones: { ...tones, [of]: tone } })),
    [updateSettings],
  );
  const guitar = usePlayAlong({
    player,
    arrangement,
    enabled: !preview,
    part: part === null || takesAmp(part) ? partId : CHORDS_TRACK,
    remembered: settings.tones,
    onRemember: rememberTone,
    ownTones: rigs.tones,
  });
  const bandSong = useMemo(
    () => ({
      doc: view,
      rhythms,
      parts,
      bpm,
      sound: viewSound,
      recording,
      stems,
      rigs: rigs.byId,
    }),
    [view, rhythms, parts, bpm, viewSound, recording, stems, rigs],
  );
  useEffect(() => {
    player.load(bandSong, sheet.bars, part);
  }, [player, bandSong, sheet.bars, part]);

  const stemsLost = usePlayerState(player, (state) => state.stemsLost);
  useEffect(() => {
    if (stemsLost > 0) {
      toast(tPlayer("stemsLost"), "error");
    }
  }, [stemsLost, toast, tPlayer]);

  // A song played to the end counts by itself.
  const counted = useRef(0);
  useEffect(() => {
    if (finished > counted.current) {
      counted.current = finished;
      if (actions.signedIn) {
        void actions.addPlayed(1);
        toast(tPlayer("finished"));
      }
    }
  }, [finished, actions, toast, tPlayer]);

  // The page follows the song.
  const root = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const layout = `${shown}:${partId}:${reading.textScale}:${reading.shapes}`;
  const { away, comeBack } = usePointer({
    rootRef: root,
    lightRef: light,
    lineRef: line,
    player,
    sheet,
    layout,
    playing: playing && shown !== "neck",
  });

  useEffect(() => {
    let byHand = false;
    const onPointer = () => {
      byHand = true;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        byHand = false;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        target?.closest('[data-slot="popover-content"], [role="slider"]')
      ) {
        return;
      }
      // A button pressed by hand keeps the focus: Space is for the song again.
      const pressed = byHand && target?.closest("button, [role=radio]");
      if (event.key === " " && (pressed || !ownsSpaceKey(target))) {
        event.preventDefault();
        if (pressed && target instanceof HTMLElement) {
          target.blur();
        }
        player.toggle();
      } else if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !target?.closest("input, textarea, select, [contenteditable]")
      ) {
        event.preventDefault();
        const bar = Math.floor(player.position() + 1e-6);
        const inside = player.position() - bar;
        player.seek(
          event.key === "ArrowRight" ? bar + 1 : inside > 0.3 ? bar : bar - 1,
        );
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [player]);

  // Chord shapes: a tap on a chord, or the rail beside the song.
  const chords = useMemo(() => chordList(view), [view]);
  const spellings = useMemo(() => chordSpellings(view), [view]);
  const browser = useChordBrowser(chords, viewSound, spellings);
  const strummer = useStrumPlayer();
  const playShape = (shape: Shape) =>
    void strummer.play("shape", shapePlayback(shape, viewSound));
  const [peek, setPeek] = useState<{
    chord: string;
    anchor: Element;
  } | null>(null);
  // An edit in the editor can remove the tapped chord: close its popover before that paints.
  const [peekView, setPeekView] = useState(view);
  if (peekView !== view) {
    setPeekView(view);
    setPeek(null);
  }

  const onTap = (event: React.MouseEvent) => {
    if (!(event.target instanceof Element)) {
      return;
    }
    const chord = event.target.closest<HTMLElement>("[data-chord]");
    const key = chordKey(chord?.dataset.chord ?? "");
    if (chord && key) {
      setPeek({ chord: key, anchor: chord });
      return;
    }
    const id = event.target.closest<HTMLElement>("[data-cell]")?.dataset.cell;
    if (id === undefined || window.getSelection()?.isCollapsed === false) {
      return;
    }
    // Words before the first chord lead to the bar they lead to.
    const cell = sheet.cells
      .slice(Number(id))
      .find((candidate) => candidate.spans.length > 0);
    const to = cell ? nearestStart(cell, player.position()) : null;
    if (to !== null) {
      player.seek(to);
      comeBack();
    }
  };

  const [deleting, setDeleting] = useState(false);
  const { artist, song } = arrangement;
  const basics = [
    arrangement.key && transpose === 0 ? arrangement.key : null,
    arrangement.tempo ? t("bpm", { bpm: arrangement.tempo }) : null,
  ].filter((fact) => fact !== null);
  // What has to be done to the guitar first.
  const facts = [
    capo > 0 ? t("capo", { fret: capo }) : null,
    sound.tuning.id !== "standard"
      ? t("tuning", { name: tTuner(`tunings.guitar.${sound.tuning.id}`) })
      : null,
    // A tab drawn with letters cannot be moved: it stays for the capo it was written for.
    capo !== written.capo + transpose &&
    view.sections.some(({ lines }) => lines.some(({ type }) => type === "tab"))
      ? t("asciiTabCapo", { fret: written.capo })
      : null,
  ].filter((fact) => fact !== null);

  // A tab says itself how to strum; on a phone the pattern stands where only chords do.
  const strumShown = rhythms.length > 0 && (shown !== "tabs" || !part);
  const hasFacts =
    shown !== "neck" && basics.length + facts.length + rhythms.length > 0;

  const viewSwitch = (className?: string) =>
    views.length > 1 ? (
      <ViewSwitch
        views={views}
        value={shown}
        onChange={(next) => change({ view: next })}
        className={className}
      />
    ) : null;

  return (
    <article
      data-player={preview ? undefined : playing ? "playing" : "idle"}
      style={{ "--text-scale": reading.textScale } as CSSProperties}
      className={cn(
        "mx-auto flex w-full flex-col",
        preview
          ? "pb-60"
          : "max-w-6xl px-4 pb-36 md:px-8 md:pb-32 print:max-w-none print:p-0",
      )}
    >
      <header
        className={cn(
          "flex items-center gap-1 md:gap-3",
          preview
            ? "justify-end pb-3 md:hidden"
            : "-mx-4 sticky top-[env(safe-area-inset-top)] z-20 h-15 bg-background/90 pr-3 pl-1.5 backdrop-blur-xl md:static md:mx-0 md:h-auto md:bg-transparent md:px-0 md:pt-3 md:backdrop-blur-none low:pt-1 print:static print:mx-0 print:h-auto print:bg-transparent print:px-0",
        )}
      >
        {!preview && <BackButton label={t("back")} />}
        {/* The editor has the title right above. */}
        {!preview && (
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold text-lg leading-tight tracking-[-0.03em] md:text-3xl md:tracking-[-0.04em] low:text-xl">
              {song.title}
            </h1>
            {!artist.slug ? (
              <p className="truncate text-muted-foreground text-sm">
                {artist.name}
              </p>
            ) : (
              <Link
                href={artistHref(artist)}
                className="relative block w-fit max-w-full truncate text-muted-foreground text-sm leading-tight outline-none transition-colors before:absolute before:-inset-1.5 hover:text-foreground focus-visible:underline md:text-base"
              >
                {artist.name}
              </Link>
            )}
          </div>
        )}
        {viewSwitch("md:hidden print:hidden")}
      </header>

      <div className="flex gap-12">
        <div className="min-w-0 flex-1">
          {hasFacts && (
            <p
              className={cn(
                "flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 pb-4 text-muted-foreground text-sm tabular-nums md:pt-3 md:pb-6",
                !preview && "md:pl-14",
                facts.length === 0 && !strumShown && "max-md:hidden",
              )}
            >
              {basics.map((fact) => (
                <span key={fact} className="max-md:hidden">
                  {fact}
                </span>
              ))}
              {facts.map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
              {rhythms.map((rhythm) => (
                <span
                  key={rhythm.key}
                  title={rhythm.name}
                  className={cn(
                    "inline-flex items-center gap-2",
                    !strumShown && "max-md:hidden",
                  )}
                >
                  {rhythms.length > 1 && (
                    <span className="font-semibold">{rhythm.key}</span>
                  )}
                  <RhythmStrip rhythm={rhythm} />
                </span>
              ))}
            </p>
          )}
          {shown !== "neck" && (
            <div
              className={cn(
                "h-2 md:h-8",
                hasFacts && "md:hidden",
                (facts.length > 0 || strumShown) && "hidden",
              )}
            />
          )}
          {reading.shapes && shown !== "neck" && (
            <ShapeRail
              browser={browser}
              player={player}
              events={events}
              onPick={(chord, anchor) => setPeek({ chord, anchor })}
              className="lg:hidden"
            />
          )}
          {shown === "neck" ? (
            <NeckView
              player={player}
              sheet={sheet}
              events={events}
              score={score}
              strum={strum}
              strings={
                score?.kind === "frets" && part?.strings.length
                  ? part.strings
                  : viewSound.tuning.strings
              }
              shapeOf={(chord) => {
                const key = chordKey(chord);
                return key
                  ? (browser.variants(key)[browser.index(key)] ??
                      voicingFor(key, viewSound.tuning.strings))
                  : null;
              }}
            />
          ) : (
            // Taps are for the hand; the keyboard has the arrows and the position slider.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              ref={root}
              onClick={onTap}
              className={cn("relative", !preview && "md:pl-14 print:pl-0")}
            >
              <SheetView
                player={player}
                sheet={sheet}
                score={score ?? strum}
                tabs={shown === "tabs"}
                covered={part !== null}
                manyRhythms={rhythms.length > 1}
              />
              <div
                ref={light}
                aria-hidden
                className="pointer-events-none absolute top-0 left-0 rounded-xl bg-primary/12 opacity-0 transition-[transform,width,height] duration-300 ease-out motion-reduce:transition-none print:hidden"
              />
              <div
                ref={line}
                aria-hidden
                className="pointer-events-none absolute top-0 left-0 w-0.5 rounded-full bg-chord opacity-0 will-change-transform print:hidden"
              />
            </div>
          )}
          {arrangement.notes && shown === "text" && (
            <p
              className={cn(
                "mt-12 max-w-prose whitespace-pre-wrap text-muted-foreground text-sm",
                !preview && "md:ml-14",
              )}
            >
              {arrangement.notes}
            </p>
          )}
        </div>
        {reading.shapes && shown !== "neck" && !preview && (
          <ShapeRail
            browser={browser}
            player={player}
            events={events}
            onPick={(chord, anchor) => setPeek({ chord, anchor })}
            side
            className="max-lg:hidden"
          />
        )}
      </div>

      {timed && recording?.youtubeId && onVideo && <VideoBox player={player} />}
      <PlayerBar
        player={player}
        sheet={sheet}
        time={onRecording ? recordingTime : time}
        preview={preview}
        away={away}
        onReturn={comeBack}
        parts={
          parts.length > 0 ? (
            <PartMenu
              parts={parts}
              selected={partId}
              onSelect={(next) => change({ part: next })}
              player={player}
              presetsOf={(of) =>
                takesAmp(of)
                  ? [
                      ...rigs.tones,
                      ...presetsOf(of).map(({ id, name }) => ({
                        id,
                        name: name[locale],
                      })),
                    ]
                  : []
              }
              songId={preview ? null : arrangement.id}
              guitar={guitar}
            />
          ) : null
        }
        guitar={
          guitar.shown ? <GuitarStrip guitar={guitar} player={player} /> : null
        }
        views={viewSwitch("border-0 bg-transparent p-0")}
        more={
          <>
            {!preview && <SongMenu actions={actions} copy={copy} />}
            <MoreMenu
              player={player}
              sheet={sheet}
              sources={[
                "band",
                ...(timed && recording?.youtubeId ? (["video"] as const) : []),
                ...(timed && bandSong.stems ? (["stems"] as const) : []),
              ]}
              simple={
                preview
                  ? null
                  : {
                      on: simple,
                      // Strumming is for the hand; its own capo makes it easy.
                      onChange: (on) =>
                        change({
                          simple: on,
                          capo: null,
                          part: on ? CHORDS_TRACK : null,
                        }),
                    }
              }
              capo={
                preview || noCapo ? null : (
                  <CapoPicker
                    value={capo}
                    authorCapo={written.capo}
                    simple={simple}
                    hints={() =>
                      capoHints(written.doc, sound.tuning.strings, written.capo)
                    }
                    onChange={(next) => change({ capo: next })}
                    className="min-h-9 rounded-full px-3 font-medium hover:bg-surface-2"
                  />
                )
              }
              transpose={transpose}
              onTranspose={
                preview ? null : (next) => change({ transpose: next })
              }
              shapes={reading.shapes}
              onShapes={reading.setShapes}
              textStep={reading.textStep}
              onTextStep={reading.setTextStep}
            />
            {!preview && (
              <SongInfo
                arrangement={arrangement}
                basics={basics}
                actions={actions}
                isAuthor={isAuthor}
                onDelete={() => setDeleting(true)}
              />
            )}
          </>
        }
      />

      <Popover
        open={peek !== null}
        onOpenChange={(open) => !open && setPeek(null)}
      >
        <PopoverContent anchor={peek?.anchor ?? null} className="w-auto p-1.5">
          {peek && (
            <ChordCard
              chord={peek.chord}
              browser={browser}
              onPlay={playShape}
              className="border-0 bg-transparent"
            />
          )}
        </PopoverContent>
      </Popover>
      {isAuthor && (
        <DeleteSheet
          arrangement={arrangement}
          open={deleting}
          onOpenChange={setDeleting}
        />
      )}
    </article>
  );
}

/** Only strings go through an amp. */
const takesAmp = ({ instrument }: SongPart) =>
  instrument === "guitar" || instrument === "bass";

/** Sounds of the amp that suit a part, and the one its author chose, whatever it is. */
function presetsOf(part: SongPart) {
  return RIG_PRESETS.filter(
    ({ id, instrument, group }) =>
      id === part.preset ||
      (instrument === part.instrument && group !== "song"),
  );
}

function BackButton({ label }: { label: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() =>
        window.history.length > 1 ? router.back() : router.push("/songs")
      }
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring print:hidden"
    >
      <ChevronLeft className="size-6" />
    </button>
  );
}
