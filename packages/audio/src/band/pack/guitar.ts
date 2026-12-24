import type { SoundId } from "../sounds";
import { synthInstrument, touchOf } from "../synth-instruments";
import { type Instrument, PLAIN, type Sample } from "../tone";
import type { BandNote } from "../types";
import { decodeAdpcm } from "./adpcm";
import type { Pack, PackZone } from "./pack";

/** From this force on the string was recorded hit hard, below it at ease. */
const HARD_GAIN = 0.9;
/** Hits at ease are darker still, as the pick barely digs in. */
const SOFT_HZ = 9500;
/** A recording of a neighbouring fret serves as another take, up to this many semitones off. */
const NEAR = 2.3;
const MOST_TAKES = 4;
const LEGATO_ATTACK = 0.006;
const LEGATO_HZ = 3600;
/** Brings the recordings to the loudness of the made-up strings that stand in for them. */
const LEVEL: Partial<Record<SoundId, number>> = { guitar: 0.5, electric: 0.61 };

type Kind = NonNullable<PackZone["touch"]>;

/** A recorded guitar: every hit on the same fret is another recording. */
export function guitarInstrument(
  name: SoundId,
  { zones, data }: Pack,
): Instrument {
  const samples = zones.map(({ rate, offset, length }, index): Sample => ({
    key: `${name}:${index}`,
    rate,
    loop: null,
    read: () => decodeAdpcm(data.subarray(offset), length),
  }));
  const knocks = synthInstrument(name);
  const hasLegato = zones.some(({ touch }) => touch === "legato");
  const level = LEVEL[name] ?? 1;
  const known = new Map<string, number[]>();

  /** Recordings that can stand for a note, the nearest first. */
  const takesOf = (midi: number, kind: Kind, hard: boolean): number[] => {
    const key = `${midi}:${kind}:${hard}`;
    let takes = known.get(key);
    if (!takes) {
      const all = zones.flatMap((zone, index) =>
        zone.touch === kind && (kind !== "pick" || zone.hard === hard)
          ? [{ index, off: Math.abs(zone.root - midi) }]
          : [],
      );
      all.sort((a, b) => a.off - b.off);
      const nearest = all[0]?.off ?? 0;
      takes = all
        .filter(({ off }) => off <= Math.max(NEAR, nearest + 0.5))
        .slice(0, MOST_TAKES)
        .map(({ index }) => index);
      known.set(key, takes);
    }
    return takes;
  };

  return {
    sustained: false,
    tones(note: BandNote, hit) {
      const touch = touchOf(note);
      if (touch === "dead" || touch === "slap") {
        return knocks.tones(note, hit);
      }
      const hard = touch === "pick" && note.gain >= HARD_GAIN;
      const slurred = touch === "legato" && !hasLegato;
      const takes = takesOf(note.midi, slurred ? "pick" : touch, hard);
      if (!takes.length) {
        return knocks.tones(note, hit);
      }
      const index = takes[(note.take ?? hit) % takes.length];
      const zone = zones[index];
      return [
        {
          ...PLAIN,
          sample: samples[index],
          rate: 2 ** ((note.midi - zone.root + (note.cents ?? 0) / 100) / 12),
          gain: zone.gain * note.gain * level,
          attack: slurred ? LEGATO_ATTACK : 0,
          release: zone.release,
          cutoff: slurred
            ? LEGATO_HZ
            : hard || touch !== "pick"
              ? null
              : SOFT_HZ * note.gain,
        },
      ];
    },
  };
}
