import { CHORDS_TRACK } from "@chordtune/audio";
import {
  parsePart,
  partNotation,
  refretBlock,
  serializePart,
  type SongPart,
  type TabBlock,
} from "@chordtune/chord-sheet";

const MAX_CAPO = 12;

const movePitches = (block: TabBlock, semitones: number): TabBlock => ({
  ...block,
  bars: block.bars.map((bar) => ({
    ...bar,
    beats: bar.beats.map((beat) => ({
      ...beat,
      notes: beat.notes.map((note) => ({
        ...note,
        pitch: Math.min(127, Math.max(0, (note.pitch ?? 0) + semitones)),
      })),
    })),
  })),
});

/** The part on the screen; one chosen before may have been deleted by the author since. */
export function shownPart(
  parts: readonly Pick<SongPart, "id" | "instrument">[],
  chosen: string | null,
): string {
  if (chosen === CHORDS_TRACK || parts.some(({ id }) => id === chosen)) {
    return chosen ?? CHORDS_TRACK;
  }
  const first =
    parts.find(({ instrument }) => instrument === "guitar") ?? parts[0];
  return first?.id ?? CHORDS_TRACK;
}

/**
 * The band after the listener moved the capo or the key. A guitar that shares the author's capo
 * moves with it and keeps its sound; everything pitched moves with the key.
 */
export function movedParts(
  parts: readonly SongPart[],
  {
    authorCapo,
    capo,
    transpose,
  }: { authorCapo: number; capo: number; transpose: number },
): readonly SongPart[] {
  if (capo === authorCapo && transpose === 0) {
    return parts;
  }
  return parts.map((part) => {
    const notation = partNotation(part);
    if (notation === "drums") {
      return part;
    }
    if (notation === "pitches") {
      return transpose === 0
        ? part
        : {
            ...part,
            source: serializePart(
              movePitches(parsePart(part).block, transpose),
              notation,
            ),
          };
    }
    const to =
      part.instrument === "guitar" && part.capo === authorCapo
        ? Math.min(MAX_CAPO, capo)
        : part.capo;
    const from = part.capo + transpose;
    if (from === to) {
      return { ...part, capo: to };
    }
    const { block } = refretBlock(
      parsePart(part).block,
      part.strings,
      from,
      to,
    );
    return { ...part, capo: to, source: serializePart(block, notation) };
  });
}
