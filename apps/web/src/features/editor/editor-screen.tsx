"use client";

import { capoHints, CHORDS_TRACK } from "@chordtune/audio";
import {
  chordList,
  type Diagnostic,
  importObsidian,
  isScoreDraft,
  parse,
  parseAlphaTex,
  PART_INSTRUMENTS,
  type SongDoc,
  songTuning,
  validate,
  withCapo,
} from "@chordtune/chord-sheet";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Redo2, Undo2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { useAuthSheet } from "@/features/auth/auth-sheet";
import { useSession } from "@/features/auth/use-session";
import { VoicingSheet } from "@/features/chords/voicing-sheet";
import { usePlayerState, useSongPlayer } from "@/features/player/use-player";
import { DEFAULT_BPM, songSound } from "@/features/rhythm/playback";
import { RhythmChips } from "@/features/rhythm/rhythm-chips";
import { useStrumPlayer } from "@/features/rhythm/use-strum-player";
import { isCapacitor, songHref } from "@/features/song/links";
import { TabEditorSheet } from "@/features/tab/tab-editor-sheet";
import { useRouter } from "@/i18n/navigation";
import { API_URL } from "@/lib/api";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import {
  dropEditorDraft,
  type EditorDraft,
  NEW_SONG,
  writeEditorDraft,
} from "./draft-store";
import {
  draftOf,
  type EditorState,
  hasErrors,
  readText,
  saveInput,
  type SongFields,
  stateOf,
  textOf,
} from "./editor-state";
import { EditorTabs, SONG, TEXT } from "./editor-tabs";
import { LeaveSheet } from "./leave-sheet";
import { editBars, headsOf } from "./model/from-part";
import { amend, commit, redo, startHistory, undo } from "./model/history";
import { isBlank, songMap } from "./model/song-map";
import { addSection, setTab, type Song } from "./model/structure";
import { newPart } from "./parts/instrument";
import { isTyping } from "./parts/keys";
import { type EditPart, padBars, songPart } from "./parts/part";
import { PartEditor } from "./parts/part-editor";
import { PartSheet } from "./parts/part-sheet";
import type { BarAction } from "./parts/use-part-editing";
import { createNotePreview } from "./play/note-preview";
import { OriginalVideo, type PlayPlace, Transport } from "./play/transport";
import { SaveButton, type SaveState, type Visibility } from "./save-button";
import { MAX_NOTES, SongMetaSheet } from "./song-meta";
import { EmptySong } from "./song/empty-song";
import { WordsEditor } from "./song/words-editor";
import { TextView } from "./text/text-view";
import { useCompact, useVisibleHeight } from "./use-screen";

const SAVED_PAUSE_MS = 700;
const DRAFT_PAUSE_MS = 500;
/** The band gets the song again only when the hand stops. */
const PLAYER_PAUSE_MS = 400;
const CHECK_PAUSE_MS = 250;
const NOTE_HINTS = [
  /```chords/,
  /^#[^#\n].*\s[-—–]\s/m,
  /^\s*(Бой|Перебор|Паттерн)\s*:/im,
];

type Checked = {
  text: string;
  state: EditorState;
  diagnostics: Diagnostic[];
};

export type Opened = {
  state: EditorState;
  /** Unsaved edits are already in it. */
  restored: boolean;
  /** Edits made to an older version, offered but not applied. */
  stale: EditorDraft | null;
  base: string | null;
};

export function EditorScreen({
  editId,
  foreign,
  visibility,
  opened,
  onReopen,
  onStartOver,
}: {
  editId: string | null;
  foreign: boolean;
  /** Who sees the song now; offered first for a new one. */
  visibility: Visibility;
  opened: Opened;
  onReopen: (opened: Opened) => void;
  onStartOver: () => void;
}) {
  const t = useTranslations("editor");
  const trpc = useTRPC();
  const router = useRouter();
  const session = useSession();
  const openAuth = useAuthSheet();
  const toast = useToast();
  const queryClient = useQueryClient();
  const strum = useStrumPlayer();
  const player = useSongPlayer();
  const onVideo = usePlayerState(player, (now) => now.source === "video");
  const compact = useCompact();
  const height = useVisibleHeight();
  const draftKey = editId ?? NEW_SONG;

  const [history, setHistory] = useState(() => startHistory(opened.state));
  const [saved, setSaved] = useState<EditorState | null>(
    opened.restored ? null : opened.state,
  );
  const [notice, setNotice] = useState<"restored" | "stale" | null>(
    opened.stale ? "stale" : opened.restored ? "restored" : null,
  );
  const [tab, setTabName] = useState<string>(
    opened.state.text === null ? SONG : TEXT,
  );
  const [place, setPlace] = useState<PlayPlace>({ from: 0, to: null });
  const [checked, setChecked] = useState<Checked | null>(null);
  const [artistId, setArtistId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metaOpen, setMetaOpen] = useState(false);
  const [partOpen, setPartOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [voicing, setVoicing] = useState<string | null>(null);
  const [tabLine, setTabLine] = useState<{
    section: number;
    line: number;
  } | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [ready, setReady] = useState<EditorState | null>(null);
  const [pendingCapo, setPendingCapo] = useState<{
    to: number;
    result: ReturnType<typeof withCapo>;
  } | null>(null);
  const [preview] = useState(createNotePreview);
  useEffect(() => () => preview.dispose(), [preview]);

  const state = history.present;
  const { fields } = state;
  const dirty = state !== saved;
  // While the text is typed, the rest of the editor lives with the last text that could be read.
  const live =
    state.text !== null && checked && !hasErrors(checked.diagnostics)
      ? checked.state
      : state;
  const { song } = live;
  const { count } = songMap(song.doc);
  const part = song.parts.find(({ id }) => id === tab) ?? null;
  const shown = tab === TEXT ? TEXT : part ? part.id : SONG;

  const change = (next: EditorState, merge?: string) =>
    setHistory((now) => commit(now, next, merge ?? null));
  /** For edits that may come in pairs, as a picked artist does: each takes the one before it. */
  const changeNow = (
    edit: (present: EditorState) => EditorState,
    merge: string,
  ) => setHistory((now) => commit(now, edit(now.present), merge));
  const changeSong = (next: Song, merge?: string) =>
    change({ ...state, song: next }, merge);
  const update = (patch: Partial<SongFields>) => {
    // Tunings that share shapes keep the author's voicings; other strings make them other chords.
    const retuned =
      patch.tuning !== undefined &&
      songTuning(patch.tuning).strings !== songTuning(fields.tuning).strings;
    if (retuned && Object.keys(fields.voicings).length > 0) {
      toast(t("voicingsReset"));
    }
    changeNow(
      (now) => ({
        ...now,
        fields: { ...now.fields, ...patch, ...(retuned && { voicings: {} }) },
      }),
      `field:${Object.keys(patch).join()}`,
    );
  };
  const changePart = (next: EditPart, merge?: string) =>
    changeSong(
      {
        ...song,
        parts: song.parts.map((one) => (one.id === next.id ? next : one)),
      },
      merge && `${next.id}:${merge}`,
    );
  const jump = useRef<((bar: number) => void) | null>(null);
  const refuse = () => toast(t("cannot"), "error");

  // Text

  const { text } = state;
  useEffect(() => {
    if (text === null || checked?.text === text) {
      return;
    }
    const timer = setTimeout(
      () => setChecked({ text, ...readText(state, text) }),
      CHECK_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [text, state, checked]);

  /** The song without unread text, or nothing when the text has mistakes. */
  const settled = (): EditorState | null => {
    if (text === null) {
      return state;
    }
    const found =
      checked?.text === text ? checked : { text, ...readText(state, text) };
    if (hasErrors(found.diagnostics)) {
      setChecked(found);
      setTabName(TEXT);
      toast(t("switchBlocked"), "error");
      return null;
    }
    return found.state;
  };

  const openTab = (next: string) => {
    if (next === shown) {
      if (part) {
        setPartOpen(true);
      }
      return;
    }
    if (shown === TEXT) {
      const read = settled();
      if (!read) {
        return;
      }
      setHistory((now) => amend(now, read));
    }
    setTabName(next);
    setPlace((now) => ({ ...now, to: null }));
  };

  // The draft on the device

  const latest = useRef({ state, dirty });
  useEffect(() => {
    latest.current = { state, dirty };
  });
  const { base } = opened;
  useEffect(() => {
    if (!dirty || saveState !== "idle") {
      return;
    }
    const timer = setTimeout(
      () => void writeEditorDraft(draftKey, draftOf(state, base)),
      DRAFT_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [state, dirty, draftKey, base, saveState]);
  useEffect(() => {
    const flush = () => {
      if (latest.current.dirty) {
        void writeEditorDraft(draftKey, draftOf(latest.current.state, base));
      }
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (latest.current.dirty) {
        flush();
        event.preventDefault();
      }
    };
    // A phone closes the page without a word, so the draft goes when it is hidden.
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("beforeunload", warn);
      // «Back» of the browser asks nothing, so the draft stays.
      flush();
    };
  }, [draftKey, base]);

  const leave = () =>
    window.history.length > 1 ? router.back() : router.push("/songs");

  // Undo from anywhere, the fields of the page aside

  const go = (move: typeof undo) => {
    const next = move(history);
    setHistory(next);
    // Text in the middle of typing can be shown only as text.
    if (next.present.text !== null) {
      setTabName(TEXT);
    }
  };
  const travel = useRef(go);
  useEffect(() => {
    travel.current = go;
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      const again =
        event.code === "KeyY" || (event.code === "KeyZ" && event.shiftKey);
      const inText =
        event.target instanceof HTMLTextAreaElement &&
        event.target.closest("[data-editor-text]");
      if (
        (event.code !== "KeyZ" && event.code !== "KeyY") ||
        (isTyping(event.target) && !inText)
      ) {
        return;
      }
      event.preventDefault();
      travel.current(again ? redo : undo);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Listening

  const bpm = live.fields.tempo ?? DEFAULT_BPM;
  const { capo, tuning, voicings } = live.fields;
  const sound = useMemo(
    () => songSound({ capo, tuning, voicings }),
    [capo, tuning, voicings],
  );
  const { recording } = song;
  const timed = (recording?.barStarts.length ?? 0) > 1;
  const transcription = recording?.transcriptionId ?? "";
  // Only the one who gave the recording may hear its instruments.
  const { data: stemFiles } = useQuery({
    ...trpc.transcriptions.byId.queryOptions({ id: transcription }),
    enabled:
      timed && transcription !== "" && Boolean(session.data) && !isCapacitor,
    retry: false,
    select: ({ draft }) => (isScoreDraft(draft) ? draft.stems : {}),
  });
  const stems = useMemo(() => {
    const files = Object.entries(stemFiles ?? {});
    return files.length > 0
      ? Object.fromEntries(
          files.map(([name, file]) => [
            name,
            `${API_URL}/transcriptions/${transcription}/stems/${file}`,
          ]),
        )
      : undefined;
  }, [stemFiles, transcription]);
  const { rhythms } = live.fields;
  const load = useMemo(
    () => () =>
      player.load(
        {
          doc: song.doc,
          rhythms,
          parts: song.parts.map(songPart),
          bpm,
          sound,
          recording,
          stems,
        },
        count,
        null,
      ),
    [
      player,
      song.doc,
      song.parts,
      recording,
      rhythms,
      bpm,
      sound,
      stems,
      count,
    ],
  );
  const loaded = useRef<(() => void) | null>(null);
  const flushPlayer = () => {
    if (loaded.current !== load) {
      loaded.current = load;
      load();
    }
  };
  useEffect(() => {
    const timer = setTimeout(() => {
      if (loaded.current !== load) {
        loaded.current = load;
        load();
      }
    }, PLAYER_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [load]);

  // Structure from a part

  const barEdit = (action: BarAction, first: number, last: number) => {
    const done = editBars(song, action, first, last);
    if (!done) {
      refuse();
      return null;
    }
    changeSong(done.song);
    if (done.bar < 0) {
      setTabName(SONG);
    }
    return done.bar;
  };

  const addPart = (instrument: (typeof PART_INSTRUMENTS)[number]) => {
    const time = song.parts[0]?.time ?? [4, 4];
    const made = newPart(song.parts, instrument, count, time);
    if (!made) {
      refuse();
      return;
    }
    changeSong({ ...song, parts: [...song.parts, made] });
    setTabName(made.id);
  };

  // What is said about the song

  const chords = useMemo(() => chordList(song.doc), [song.doc]);
  const hints = useMemo(
    () =>
      metaOpen
        ? capoHints(song.doc, sound.tuning.strings, fields.capo ?? 0)
        : null,
    [metaOpen, song.doc, sound.tuning.strings, fields.capo],
  );
  const pickCapo = (next: number | null) => {
    const from = fields.capo ?? 0;
    const to = next ?? 0;
    if (to === from) {
      setPendingCapo(null);
      return;
    }
    if (count === 0) {
      update({ capo: to || null });
      return;
    }
    setPendingCapo({
      to,
      result: withCapo(song.doc, sound.tuning.strings, from, to),
    });
  };
  const recalculate = () => {
    if (!pendingCapo) {
      return;
    }
    if (Object.keys(fields.voicings).length > 0) {
      toast(t("voicingsResetCapo"));
    }
    change({
      ...state,
      fields: { ...fields, capo: pendingCapo.to || null, voicings: {} },
      song: { ...song, doc: pendingCapo.result.doc },
    });
    setPendingCapo(null);
  };

  // A new song

  const start = (doc: SongDoc) => {
    const next = { ...song, doc };
    changeSong({
      ...next,
      parts: song.parts.map((one) => padBars(one, songMap(doc).count)),
    });
  };
  const takeNote = (pasted: string): boolean => {
    if (!NOTE_HINTS.some((hint) => hint.test(pasted))) {
      return false;
    }
    const note = importObsidian(pasted);
    change({
      ...state,
      fields: {
        ...fields,
        artist: note.artist || fields.artist,
        title: note.title || fields.title,
        capo: note.capo,
        tempo: note.tempo,
        notes: note.notes.slice(0, MAX_NOTES),
        rhythms: note.rhythms,
      },
      song: { ...song, doc: parse(note.content).doc },
    });
    toast(t("imported"));
    return true;
  };

  // Saving

  const onSaved = (result: {
    id: string;
    artistSlug: string;
    songSlug: string;
  }) => {
    setSaved(state);
    latest.current = { state, dirty: false };
    void dropEditorDraft(draftKey);
    void queryClient.invalidateQueries(trpc.arrangements.pathFilter());
    void queryClient.invalidateQueries(trpc.library.pathFilter());
    void queryClient.invalidateQueries(trpc.songs.list.queryFilter());
    setSaveState("saved");
    setTimeout(() => router.push(songHref(result)), SAVED_PAUSE_MS);
  };
  const onFailed = (failure: { message: string }) => {
    setSaveState("idle");
    setError(t("saveFailed", { message: failure.message }));
  };
  const create = useMutation(
    trpc.arrangements.create.mutationOptions({
      onSuccess: onSaved,
      onError: onFailed,
    }),
  );
  const edit = useMutation(
    trpc.arrangements.update.mutationOptions({
      onSuccess: onSaved,
      onError: onFailed,
    }),
  );

  /** Checks the song first: what is wrong with it is said before «who will see it». */
  const askToSave = () => {
    setError(null);
    const checkedSong = settled();
    if (!checkedSong) {
      return;
    }
    const said = checkedSong.fields;
    const artist = said.artist.trim();
    const title = said.title.trim();
    if (!artist || !title) {
      setError(t("required"));
      setMetaOpen(true);
      return;
    }
    const [problem] = validate(checkedSong.song.doc, said.rhythms).filter(
      ({ severity }) => severity === "error",
    );
    if (problem) {
      setError(problem.message);
      return;
    }
    if (!session.data) {
      openAuth();
      return;
    }
    setReady(checkedSong);
  };
  const save = (status: Visibility) => {
    if (!ready) {
      return;
    }
    setReady(null);
    const input = { ...saveInput(ready, foreign), status };
    player.pause();
    setSaveState("saving");
    if (editId && !foreign) {
      edit.mutate({ ...input, id: editId });
    } else {
      create.mutate(input);
    }
  };

  const heads = useMemo(() => headsOf(song.doc), [song.doc]);
  const line =
    tabLine && song.doc.sections[tabLine.section]?.lines[tabLine.line];
  const empty =
    count === 0 &&
    shown === SONG &&
    song.doc.sections.every(
      ({ label, lines }) =>
        label === null &&
        lines.every((one) => one.type === "line" && isBlank(one.items)),
    );
  const original =
    timed && stems ? "stems" : timed && recording?.youtubeId ? "video" : null;

  return (
    <div
      data-video={onVideo || undefined}
      inert={saveState !== "idle"}
      className="fixed inset-x-0 top-0 z-[45] flex h-dvh flex-col bg-background md:data-video:[--video-side:25rem]"
      style={height === null ? undefined : { height }}
    >
      <header className="flex items-center gap-1 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:px-6">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("close")}
          className="size-11 shrink-0"
          onClick={() => (dirty ? setLeaving(true) : leave())}
        >
          <X className="size-5" />
        </Button>
        <button
          type="button"
          onClick={() => {
            const read = settled();
            if (read) {
              setHistory((now) => amend(now, read));
              setMetaOpen(true);
            }
          }}
          className="group flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0">
            <span
              className={cn(
                "block truncate font-semibold leading-tight",
                !fields.title.trim() && "text-muted-foreground",
              )}
            >
              {live.fields.title.trim() || t("metaPlaceholder")}
            </span>
            {live.fields.artist.trim() && (
              <span className="block truncate text-muted-foreground text-xs">
                {live.fields.artist.trim()}
              </span>
            )}
          </span>
          <Pencil className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("undo")}
          title={`${t("undo")} · Ctrl Z`}
          className="size-11 shrink-0"
          disabled={history.past.length === 0}
          onClick={() => go(undo)}
        >
          <Undo2 className="size-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("redo")}
          title={`${t("redo")} · Ctrl Shift Z`}
          className={cn(
            "mr-1 size-11 shrink-0",
            history.future.length === 0 && "max-md:hidden",
          )}
          disabled={history.future.length === 0}
          onClick={() => go(redo)}
        >
          <Redo2 className="size-5" />
        </Button>
        <SaveButton
          state={saveState}
          visibility={visibility}
          asking={ready !== null}
          onAskingChange={(asking) => !asking && setReady(null)}
          onClick={askToSave}
          onSave={save}
        />
      </header>

      {!empty && (
        <EditorTabs
          parts={song.parts}
          shown={shown}
          canAdd={count > 0 && shown !== TEXT}
          onOpen={openTab}
          onAdd={addPart}
        />
      )}

      {error && (
        <p className="mx-3 mb-1 rounded-xl bg-destructive/10 px-3.5 py-2 text-destructive text-sm md:mx-8">
          {error}
        </p>
      )}
      {(notice || foreign) && (
        <p className="mx-3 mb-1 flex min-h-11 items-center justify-between gap-3 rounded-xl bg-surface-2 py-1 pr-1.5 pl-3.5 text-sm md:mx-8">
          {notice ? t(`draft.${notice}`) : t("copyNotice")}
          {notice && (
            <span className="flex shrink-0">
              <Button
                variant="ghost"
                onClick={() => {
                  if (notice === "restored") {
                    latest.current.dirty = false;
                    onStartOver();
                  } else if (opened.stale) {
                    onReopen({
                      state: stateOf(opened.stale),
                      restored: true,
                      stale: null,
                      base,
                    });
                  }
                }}
              >
                {t(notice === "restored" ? "draft.drop" : "draft.take")}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("draft.hide")}
                onClick={() => setNotice(null)}
              >
                <X />
              </Button>
            </span>
          )}
        </p>
      )}

      <OriginalVideo player={player} />
      {empty ? (
        <EmptySong
          onNote={takeNote}
          onDoc={start}
          onGrid={() => changeSong(addSection(song, t("song.firstSection"), 8))}
        />
      ) : shown === TEXT ? (
        <div className="contents" data-editor-text>
          <TextView
            text={textOf(state)}
            diagnostics={
              text !== null && checked ? checked.diagnostics : NO_PROBLEMS
            }
            onText={(next) => change({ ...state, text: next }, "text")}
          />
        </div>
      ) : part && count > 0 ? (
        <PartEditor
          key={part.id}
          part={padBars(part, count)}
          count={count}
          start={Math.min(count - 1, Math.floor(place.from))}
          heads={heads}
          compact={compact}
          player={player}
          preview={preview}
          jump={jump}
          onPart={changePart}
          onBars={barEdit}
          onPlace={(from, to) => setPlace({ from, to })}
          onRefuse={refuse}
        />
      ) : (
        <WordsEditor
          song={song}
          keyText={fields.key}
          rhythms={fields.rhythms}
          start={Math.min(Math.max(0, count - 1), Math.floor(place.from))}
          compact={compact}
          player={player}
          jump={jump}
          onSong={changeSong}
          onPlace={(from, to) => setPlace({ from, to })}
          onRefuse={refuse}
          onVoicing={setVoicing}
          onEditTab={(section, at) => setTabLine({ section, line: at })}
        />
      )}
      {!empty && (
        <Transport
          player={player}
          place={place}
          count={count}
          track={
            part?.id ??
            (shown === SONG && song.parts.length > 0 ? CHORDS_TRACK : null)
          }
          trackName={part?.name ?? t("play.chords")}
          original={original}
          onBeforePlay={flushPlayer}
          onStop={(bar) => {
            if (jump.current) {
              jump.current(bar);
            } else {
              setPlace({ from: bar, to: null });
            }
          }}
        />
      )}

      <SongMetaSheet
        open={metaOpen}
        onOpenChange={(open) => {
          setMetaOpen(open);
          if (!open) {
            setPendingCapo(null);
          }
        }}
        fields={fields}
        onChange={update}
        capoHints={hints}
        pendingCapo={
          pendingCapo && {
            to: pendingCapo.to,
            unreachable: pendingCapo.result.unreachable,
            brokenTabs: pendingCapo.result.brokenTabs,
          }
        }
        onCapoPick={pickCapo}
        onRecalculate={recalculate}
        onKeepWritten={() => {
          if (pendingCapo) {
            update({ capo: pendingCapo.to || null });
          }
          setPendingCapo(null);
        }}
        artistId={artistId}
        adds={editId === null || foreign}
        onArtistMatch={setArtistId}
        onDeezerPick={(deezerPick) =>
          changeNow((now) => ({ ...now, deezerPick }), "field:artist")
        }
      >
        <RhythmChips
          rhythms={fields.rhythms}
          onChange={(next) => update({ rhythms: next })}
          chords={chords}
          bpm={bpm}
          player={strum}
        />
      </SongMetaSheet>
      <PartSheet
        part={part}
        open={partOpen}
        onOpenChange={setPartOpen}
        onPart={changePart}
        onRemove={() => {
          if (part) {
            changeSong({
              ...song,
              parts: song.parts.filter(({ id }) => id !== part.id),
            });
            setTabName(SONG);
            toast(t("part.removed", { name: part.name }));
          }
        }}
      />
      <VoicingSheet
        chord={voicing}
        sound={sound}
        player={strum}
        onClose={() => setVoicing(null)}
        onPick={(shape) => {
          if (voicing) {
            const { [voicing]: _old, ...rest } = fields.voicings;
            update({ voicings: shape ? { ...rest, [voicing]: shape } : rest });
          }
        }}
      />
      <TabEditorSheet
        source={line && line.type === "alphatex" ? line.source : null}
        bpm={bpm}
        sound={sound}
        player={strum}
        onClose={() => setTabLine(null)}
        onSave={(source) => {
          if (tabLine) {
            const { block } = parseAlphaTex(source);
            changeSong(
              setTab(song, tabLine.section, tabLine.line, source, block),
            );
          }
          setTabLine(null);
        }}
      />
      <LeaveSheet
        open={leaving}
        onOpenChange={setLeaving}
        onSave={() => {
          setLeaving(false);
          askToSave();
        }}
        onKeep={() =>
          void writeEditorDraft(draftKey, draftOf(state, base)).then(leave)
        }
        onDrop={() => {
          setSaved(state);
          latest.current.dirty = false;
          void dropEditorDraft(draftKey).then(leave);
        }}
      />
    </div>
  );
}

const NO_PROBLEMS: readonly Diagnostic[] = [];
