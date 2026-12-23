"use client";

import {
  chordList,
  type Diagnostic,
  fromChordsOverLyrics,
  type ImportedSong,
  type Rhythm,
  serialize,
  type SongDoc,
  toChordsOverLyrics,
  validate,
  type Voicings,
} from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { EditorChords } from "@/features/chords/editor-chords";
import { VoicingSheet } from "@/features/chords/voicing-sheet";
import {
  beatAt,
  playingAt,
  sectionPlayback,
  type SongSound,
  tabPlayback,
} from "@/features/rhythm/playback";
import type { StrumPlayerControls } from "@/features/rhythm/use-strum-player";

import { EditorDock } from "./editor-dock";
import { TextEditor } from "./text-editor";
import { type ActiveChord, VisualEditor } from "./visual-editor";

export type EditorMode = "visual" | "text" | "check";
type Mode = EditorMode;

const UNKNOWN_RHYTHM_RE = /^Unknown rhythm: (\w)$/;

/** Rhythm markers that point at missing patterns; they block saving. */
export function unknownRhythmKeys(doc: SongDoc, rhythms: Rhythm[]): string[] {
  const keys = validate(doc, rhythms).flatMap(
    (diagnostic) => UNKNOWN_RHYTHM_RE.exec(diagnostic.message)?.[1] ?? [],
  );
  return [...new Set(keys)];
}

export function ChordEditor({
  doc,
  docVersion,
  onDocChange,
  onImport,
  rhythms,
  bpm,
  sound,
  player,
  preview,
  onVoicingsChange,
}: {
  doc: SongDoc;
  /** Bumped when the document is replaced from outside (draft, import), to refresh the text. */
  docVersion: number;
  onDocChange: (doc: SongDoc) => void;
  onImport: (song: ImportedSong) => void;
  rhythms: Rhythm[];
  bpm: number;
  sound: SongSound;
  player: StrumPlayerControls;
  /** The song page as readers will see it, for «Проверить». */
  preview: React.ReactNode;
  onVoicingsChange: (voicings: Voicings) => void;
}) {
  const t = useTranslations("editor");
  // An empty song starts as text: typing is the quickest way in.
  const [mode, setMode] = useState<Mode>(() =>
    serialize(doc).trim() ? "visual" : "text",
  );
  const [text, setText] = useState(() => toChordsOverLyrics(doc));
  const [errors, setErrors] = useState<Diagnostic[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [voicingChord, setVoicingChord] = useState<string | null>(null);
  const chords = useMemo(() => chordList(doc), [doc]);

  // Only reset when doc is replaced from outside, tracked via docVersion to avoid re-running on every doc mutation
  useEffect(() => {
    setText(toChordsOverLyrics(doc));
    setErrors([]);
  }, [doc, docVersion]);

  const changeText = (value: string) => {
    setText(value);
    setBlocked(false);
    const parsed = fromChordsOverLyrics(value);
    setErrors(
      parsed.diagnostics.filter(
        (diagnostic) => diagnostic.severity === "error",
      ),
    );
    onDocChange(parsed.doc);
  };

  const switchMode = (next: Mode) => {
    if (next === mode) {
      return;
    }
    if (next !== "text" && errors.length > 0) {
      setBlocked(true);
      return;
    }
    if (next === "text") {
      setText(toChordsOverLyrics(doc));
    }
    player.stop();
    setMode(next);
  };

  const options = { bpm, ...sound };
  const playingId = player.playing ?? "";
  const sectionMatch = /^section:(\d+)$/.exec(playingId);
  const tabMatch = /^tab:(\d+:\d+)$/.exec(playingId);
  const playingSection = sectionMatch ? Number(sectionMatch[1]) : null;
  const playingTab = tabMatch?.[1] ?? null;

  const tabAt = (section: number, line: number) => {
    const found = doc.sections[section]?.lines[line];
    return found?.type === "alphatex"
      ? tabPlayback(found.block, {
          ...options,
          bpm: doc.sections[section]?.tempo ?? bpm,
        })
      : null;
  };

  let active: ActiveChord = null;
  if (playingSection !== null) {
    active = playingAt(
      sectionPlayback(doc, rhythms, playingSection, options),
      player.position,
    );
  } else if (playingTab) {
    const [section = 0, line = 0] = playingTab.split(":").map(Number);
    const playback = tabAt(section, line);
    active = playback
      ? { section, line, item: null, beat: beatAt(playback, player.position) }
      : null;
  }

  const missing = unknownRhythmKeys(doc, rhythms);

  return (
    <section className="flex flex-col gap-4">
      {mode === "check" ? (
        preview
      ) : mode === "text" ? (
        <TextEditor text={text} onTextChange={changeText} onImport={onImport} />
      ) : (
        <>
          <EditorChords
            chords={chords}
            sound={sound}
            onEdit={setVoicingChord}
          />
          <VisualEditor
            doc={doc}
            onChange={onDocChange}
            rhythms={rhythms}
            active={active}
            songBpm={bpm}
            sound={sound}
            player={player}
            playingSection={playingSection}
            onPlaySection={(section) => {
              const { notes } = sectionPlayback(doc, rhythms, section, options);
              player.toggle(`section:${section}`, notes);
            }}
            playingTab={playingTab}
            onPlayTab={(section, line) => {
              const playback = tabAt(section, line);
              if (playback) {
                player.toggle(`tab:${section}:${line}`, playback.notes);
              }
            }}
            onEditVoicing={setVoicingChord}
          />
        </>
      )}
      <VoicingSheet
        chord={voicingChord}
        sound={sound}
        player={player}
        onClose={() => setVoicingChord(null)}
        onPick={(shape) => {
          if (!voicingChord) {
            return;
          }
          const { [voicingChord]: _old, ...rest } = sound.voicings;
          onVoicingsChange(shape ? { ...rest, [voicingChord]: shape } : rest);
        }}
      />

      {(errors.length > 0 || missing.length > 0 || blocked) && (
        <ul className="flex flex-col gap-1 rounded-2xl bg-destructive/10 px-3.5 py-2.5 text-destructive text-sm">
          {blocked && <li>{t("switchBlocked")}</li>}
          {errors.map((error) => (
            <li key={`${error.line}:${error.col}:${error.message}`}>
              {t("lineError", { line: error.line, message: error.message })}
            </li>
          ))}
          {missing.map((key) => (
            <li key={key}>{t("unknownRhythm", { key })}</li>
          ))}
        </ul>
      )}
      <EditorDock mode={mode} onChange={switchMode} />
    </section>
  );
}
