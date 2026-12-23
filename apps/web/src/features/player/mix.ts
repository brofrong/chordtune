import { CHORDS_TRACK, STEM_PREFIX } from "@chordtune/audio";
import type { TrackSettings } from "@chordtune/audio/browser";
import type { SongPart } from "@chordtune/chord-sheet";

const OFF = { muted: true, solo: false } as const;

/** The track of the original a part is heard in. */
export function stemOf(parts: readonly SongPart[], id: string): string | null {
  const instrument =
    id === CHORDS_TRACK
      ? "guitar"
      : parts.find((part) => part.id === id)?.instrument;
  return instrument ? STEM_PREFIX + instrument : null;
}

/**
 * What the listener set for every track of the band and of the original, with the part they play
 * themselves kept silent over it. What is set meanwhile sounds once they stop playing.
 */
export class Mix {
  private readonly chosen = new Map<string, TrackSettings>();
  private silent: readonly string[] = [];

  constructor(
    private readonly send: (id: string, settings: TrackSettings) => void,
  ) {}

  /** A song came with its own settings: those are what a track goes back to. */
  start(tracks: readonly { id: string; muted: boolean }[]) {
    this.chosen.clear();
    for (const { id, muted } of tracks) {
      this.chosen.set(id, { muted, solo: false });
    }
    for (const id of this.silent) {
      this.send(id, OFF);
    }
  }

  set(id: string, patch: TrackSettings) {
    this.chosen.set(id, { ...this.chosen.get(id), ...patch });
    this.send(id, this.silent.includes(id) ? { ...patch, ...OFF } : patch);
  }

  silence(ids: readonly string[]) {
    const before = this.silent;
    this.silent = ids;
    for (const id of ids) {
      if (!before.includes(id)) {
        this.send(id, OFF);
      }
    }
    for (const id of before) {
      if (!ids.includes(id)) {
        this.send(id, { muted: false, solo: false, ...this.chosen.get(id) });
      }
    }
  }
}
