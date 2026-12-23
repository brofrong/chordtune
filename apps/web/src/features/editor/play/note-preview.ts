import { CHORDS_TRACK } from "@chordtune/audio";
import { type BandPlayer, createBandPlayer } from "@chordtune/audio/browser";
import { parse, songTuning } from "@chordtune/chord-sheet";

import { barTicks, type GridNote, NO_PROPS, writeBar } from "../parts/notes";
import { type EditPart, songPart, withBars } from "../parts/part";

const BPM = 100;
const LENGTH = 720;

export type NotePreview = {
  /** Sounds notes together on the instrument of the part. */
  play(
    part: EditPart,
    notes: readonly Pick<GridNote, "string" | "fret" | "pitch">[],
  ): void;
  dispose(): void;
};

/** What was just written, on the same instrument the band plays it with. */
export function createNotePreview(): NotePreview {
  const { doc } = parse("|${C}|");
  let band: BandPlayer | null = null;
  let turn = 0;
  return {
    play(part, notes) {
      if (notes.length === 0) {
        return;
      }
      const mine = ++turn;
      band ??= createBandPlayer();
      const player = band;
      const bar = writeBar({
        ticks: barTicks([4, 4]),
        marks: [],
        notes: notes.map(({ string, fret, pitch }) => ({
          start: 0,
          end: LENGTH,
          tie: false,
          string,
          fret,
          ...(pitch !== undefined && { pitch }),
          effects: {},
          props: NO_PROPS,
        })),
      });
      void player
        .load({
          doc,
          rhythms: [],
          parts: [
            songPart(withBars({ ...part, time: [4, 4], tempo: null }, [bar])),
          ],
          bpm: BPM,
          sound: { capo: null, tuning: songTuning("standard"), voicings: {} },
        })
        .then(() => {
          if (mine === turn) {
            player.setTrack(CHORDS_TRACK, { muted: true });
            return player.play(0);
          }
        })
        .catch(() => {});
    },
    dispose() {
      turn++;
      band?.dispose();
      band = null;
    },
  };
}
