import {
  chordList,
  type Diagnostic,
  MAX_TEMPO,
  MIN_TEMPO,
  parse,
  parseSong,
  serialize,
  serializeSong,
  type SongPart,
  type SongRecording,
} from "@chordtune/chord-sheet";

import type { DeezerPick } from "./artist-field";
import type { EditorDraft } from "./draft-store";
import type { Song } from "./model/structure";
import { type EditPart, editPart, partSource, songPart } from "./parts/part";
import { type Draft, EMPTY_DRAFT } from "./use-draft";

export type SongFields = Omit<Draft, "content" | "deezerPick" | "savedAt">;

/** Everything undo goes back through. */
export type EditorState = {
  fields: SongFields;
  deezerPick: DeezerPick | null;
  song: Song;
  /** The song as text while it is being typed; `null` when it says the same as `song`. */
  text: string | null;
};

export type StoredSong = Draft & {
  parts: SongPart[];
  recording: SongRecording | null;
  text?: string | null;
};

export const EMPTY_SONG: StoredSong = {
  ...EMPTY_DRAFT,
  parts: [],
  recording: null,
};

const hasLabelOrLines = (song: Song["doc"]) =>
  song.sections.filter(
    (section) => section.label !== null || section.lines.length > 0,
  );

function readSong(
  content: string,
  parts: readonly SongPart[],
  recording: SongRecording | null,
  known: readonly EditPart[] = [],
): Song {
  const { doc } = parse(content);
  return {
    doc: { ...doc, sections: hasLabelOrLines(doc) },
    recording,
    parts: parts.map((part) => {
      // A part that did not change keeps its bars, so nothing of it is drawn again.
      const same = known.find((other) => other.id === part.id);
      return same && partSource(same) === part.source
        ? {
            ...same,
            ...part,
            strings:
              same.strings.join() === part.strings.join()
                ? same.strings
                : part.strings,
          }
        : editPart(part).part;
    }),
  };
}

export function stateOf(stored: StoredSong): EditorState {
  const { artist, title, capo, tuning, voicings, zenMode, tempo } = stored;
  const { key, notes, rhythms, deezerPick, content, parts, recording } = stored;
  return {
    fields: {
      artist,
      title,
      capo,
      tuning,
      voicings,
      zenMode,
      tempo,
      key,
      notes,
      rhythms,
    },
    deezerPick,
    song: readSong(content, parts, recording),
    text: stored.text ?? null,
  };
}

export function draftOf(
  state: EditorState,
  base: string | null,
  savedAt = Date.now(),
): EditorDraft {
  const { fields, deezerPick, song, text } = state;
  return {
    ...fields,
    deezerPick,
    content: serialize(song.doc),
    parts: song.parts.map(songPart),
    recording: song.recording,
    text,
    base,
    savedAt,
  };
}

/** The whole song in one text: what is said about it, the rhythms, the words and the parts. */
export function textOf(state: EditorState): string {
  if (state.text !== null) {
    return state.text;
  }
  const { fields, song } = state;
  return serializeSong({
    title: fields.title,
    artist: fields.artist,
    key: fields.key.trim() || null,
    capo: fields.capo,
    tempo: fields.tempo,
    tuning: fields.tuning,
    notes: fields.notes,
    content: serialize(song.doc),
    rhythms: fields.rhythms,
    voicings: fields.voicings,
    parts: song.parts.map(songPart),
    recording: song.recording,
  });
}

/** Reads the text back. What the text does not hold stays as it was. */
export function readText(
  state: EditorState,
  text: string,
): { state: EditorState; diagnostics: Diagnostic[] } {
  const { song, diagnostics } = parseSong(text);
  const { content, parts, recording, ...fields } = song;
  return {
    state: {
      ...state,
      fields: { ...state.fields, ...fields, key: song.key ?? "" },
      deezerPick:
        state.deezerPick?.name === song.artist ? state.deezerPick : null,
      song: readSong(content, parts, recording, state.song.parts),
      text: null,
    },
    diagnostics,
  };
}

export const hasErrors = (diagnostics: readonly Diagnostic[]) =>
  diagnostics.some(({ severity }) => severity === "error");

/** What the site stores. `copy` makes it a song of whoever saves it. */
export function saveInput(
  { fields, deezerPick, song }: EditorState,
  copy: boolean,
) {
  const { artist, title, voicings, tempo, key, ...rest } = fields;
  const name = artist.trim();
  const chords = chordList(song.doc);
  const { recording } = song;
  return {
    ...rest,
    // A Deezer pick counts only while the field still holds the picked name.
    artist:
      deezerPick?.name === name
        ? { deezerId: deezerPick.deezerId, name }
        : { name },
    song: { title: title.trim() },
    content: serialize(song.doc),
    capo: fields.capo || null,
    // Shapes of chords that are gone would count against the limit.
    voicings: Object.fromEntries(
      Object.entries(voicings).filter(([chord]) => chords.includes(chord)),
    ),
    tempo:
      tempo === null
        ? null
        : Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Math.round(tempo))),
    key: key.trim() || null,
    parts: song.parts.map((part) => {
      const stored = songPart(part);
      return { ...stored, name: stored.name.trim() || part.id };
    }),
    // The instruments of a recording can be heard only by who gave it.
    recording:
      recording && copy ? { ...recording, transcriptionId: null } : recording,
  };
}
