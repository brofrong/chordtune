import { suggestPresets } from "@chordtune/audio";
import type { SongPart } from "@chordtune/chord-sheet";

/** General MIDI guitars whose name says how they sound. */
const BY_PROGRAM: Record<number, string> = {
  24: "acoustic",
  25: "acoustic",
  26: "jazz",
  29: "crunch",
  30: "classic-rock",
};

/**
 * Gives guitars and basses the sound of the song or the artist when there is one. For a score the
 * author's choice of instrument counts too; a transcriber only knows that it is a guitar.
 */
export function withPresets(
  parts: readonly SongPart[],
  {
    artist,
    title,
    byProgram,
  }: { artist: string; title: string; byProgram: boolean },
): SongPart[] {
  // A band that is loud elsewhere plays its ballads without drums and on a plain guitar.
  const loud = parts.some((part) => part.instrument === "drums");
  return parts.map((part) => {
    if (part.instrument !== "guitar" && part.instrument !== "bass") {
      return part;
    }
    const [best] = suggestPresets(
      {
        artist,
        song: title,
        instrument:
          part.instrument === "bass" ? `bass ${part.name}` : part.name,
      },
      1,
    );
    const preset =
      best?.reason === "song" || (best?.reason === "artist" && loud)
        ? best.preset.id
        : byProgram && part.instrument === "guitar"
          ? (BY_PROGRAM[part.program] ?? null)
          : null;
    return { ...part, preset };
  });
}
