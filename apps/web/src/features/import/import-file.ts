import {
  type DraftedSong,
  isTempo,
  parse,
  serialize,
  songFromDraft,
  timeline,
} from "@chordtune/chord-sheet";

import { keyOf } from "./key";
import { midiDraft, NoNotes } from "./midi";

/** Guitar Pro 3–8, and what its importer reads besides. */
const SCORE_RE = /\.(gp[345678x]?|gpx|gtp|musicxml|mxl|xml|cap|capx)$/i;
const MIDI_RE = /\.(midi?|kar)$/i;

/** Everything the drop zone takes; audio only when there is a transcriber. */
export const SCORE_FILES =
  ".gp,.gp3,.gp4,.gp5,.gp6,.gp7,.gp8,.gpx,.gtp,.musicxml,.mxl,.mid,.midi,.kar";

export type FileKind = "score" | "midi" | "audio";

export function fileKind(file: Pick<File, "name" | "type">): FileKind | null {
  if (MIDI_RE.test(file.name) || /^audio\/(x-)?midi?$/.test(file.type)) {
    return "midi";
  }
  if (SCORE_RE.test(file.name)) {
    return "score";
  }
  return /^(audio|video)\//.test(file.type) ||
    /\.(mp3|m4a|aac|wav|flac|ogg|opus|wma|aiff?|mp4|webm|mov)$/i.test(file.name)
    ? "audio"
    : null;
}

export type LocalImport = {
  song: DraftedSong;
  /** Tracks of the file that did not become parts. */
  skipped: string[];
};

/** Turns a score or a MIDI file into a song right here; nothing is sent anywhere. */
export async function importFile(file: File): Promise<LocalImport> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const named = guessName(file.name);
  if (fileKind(file) === "midi") {
    const { draft, tempos } = midiDraft(bytes);
    const song = songFromDraft(
      { ...draft, ...named, title: named.title || draft.title },
      { exactBars: true },
    );
    const usual = Math.round(median(tempos) ?? song.tempo);
    const tempo = isTempo(usual) ? usual : song.tempo;
    return {
      song: withoutRecording({
        ...song,
        tempo,
        content: withTempos(song, tempos, tempo),
      }),
      skipped: [],
    };
  }
  // Over a megabyte of code, needed by nobody else.
  const [alphaTab, { importScore }] = await Promise.all([
    import("@coderline/alphatab/core"),
    import("./score"),
  ]);
  // A bad file is told to the user, not to the console.
  alphaTab.Logger.logLevel = alphaTab.LogLevel.None;
  const { draft, parts, tempo, tempos, capo, tuning, skipped } = importScore(
    alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes),
    alphaTab,
  );
  if (parts.length === 0) {
    throw new NoNotes();
  }
  const song = songFromDraft(
    {
      ...draft,
      key: keyOf(draft.tracks),
      title: draft.title ?? named.title,
      artist: draft.artist ?? named.artist,
    },
    { exactBars: true, tuning, capo },
  );
  return {
    song: withoutRecording({
      ...song,
      parts,
      tempo,
      content: withTempos(song, tempos, tempo),
    }),
    skipped,
  };
}

/** A score has no recording to follow, so the song keeps its own tempo. */
function withoutRecording(song: DraftedSong): DraftedSong {
  return { ...song, recording: { ...song.recording, barStarts: [] } };
}

const median = (values: readonly number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/** Sections that go at another tempo than the song say so in their headers. */
function withTempos(
  { content, rhythms }: Pick<DraftedSong, "content" | "rhythms">,
  tempos: readonly number[],
  tempo: number,
): string {
  const { doc } = parse(content);
  const starts = new Map<number, number>();
  for (const event of timeline(doc, rhythms)) {
    if (!starts.has(event.section)) {
      starts.set(event.section, event.bar);
    }
  }
  doc.sections.forEach((section, index) => {
    const from = starts.get(index);
    if (from === undefined || section.label === null) {
      return;
    }
    const next = [...starts.values()].find((start) => start > from);
    const middle = Math.round(median(tempos.slice(from, next)) ?? tempo);
    if (isTempo(middle) && Math.abs(middle - tempo) > tempo * 0.03) {
      section.tempo = middle;
    }
  });
  return serialize(doc);
}

/** `Кино - Группа крови (live).mp3` → artist and title. */
export function guessName(name: string): {
  artist: string | null;
  title: string | null;
} {
  const text = name
    .replace(/\.\w{1,8}$/, "")
    .replaceAll("_", " ")
    .replace(
      /\s*[([](official|audio|video|lyrics?|remaster|ver\s*\d)[^)\]]*[)\]]/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
  const [, artist, title] = /^(.+?)\s+[-–—]\s+(.+)$/.exec(text) ?? [];
  return artist && title
    ? { artist: artist.replace(/^\d{1,3}[.)\s]+(?=\S)/, ""), title }
    : { artist: null, title: text || null };
}
