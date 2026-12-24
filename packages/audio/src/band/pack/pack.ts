import type { Instrument, Sample, Tone } from "../tone";
import { PLAIN } from "../tone";
import { decodeAdpcm } from "./adpcm";

/** A recording and the keys that play it. */
export type PackZone = {
  keys: readonly [number, number];
  /** Key at which it sounds at its own speed. */
  root: number;
  rate: number;
  /** Bytes from the start of the data, and samples. */
  offset: number;
  length: number;
  /** In samples. */
  loop: readonly [number, number] | null;
  gain: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  oneShot: boolean;
  choke: string | null;
  /** Guitars: how the string was set going, and whether it was hit hard. */
  touch?: "pick" | "legato" | "palm";
  hard?: boolean;
};

/** Four bytes with the length of the JSON, the JSON, and the sound of all zones. */
export function writePack(
  zones: readonly PackZone[],
  data: readonly Uint8Array[],
): Uint8Array<ArrayBuffer> {
  const header = new TextEncoder().encode(JSON.stringify(zones));
  const size = data.reduce((sum, { length }) => sum + length, 0);
  const bytes = new Uint8Array(4 + header.length + size);
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  let at = 4 + header.length;
  for (const part of data) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

export type Pack = { zones: PackZone[]; data: Uint8Array };

export function readPack(bytes: Uint8Array): Pack {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(
    0,
    true,
  );
  return {
    zones: JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))),
    data: bytes.subarray(4 + length),
  };
}

/** The harder drum kit lives this many keys higher in the same file: the cymbals are shared. */
export const ROCK_KIT = 100;

export type PackInstrumentOptions = {
  /** Which key of the pack plays a note. */
  key?: (midi: number) => number;
  /** Brings percussion to life: no two hits at quite the same pitch. */
  wobble?: number;
  sustained?: boolean;
};

export function packInstrument(
  name: string,
  { zones, data }: Pack,
  {
    key = (midi) => midi,
    wobble = 0,
    sustained = false,
  }: PackInstrumentOptions,
): Instrument {
  const samples = zones.map(
    ({ rate, offset, length, loop }, index): Sample => ({
      key: `${name}:${index}`,
      rate,
      loop: loop && [loop[0] / rate, loop[1] / rate],
      read: () => decodeAdpcm(data.subarray(offset), length),
    }),
  );
  return {
    sustained,
    tones(note, hit): Tone[] {
      const midi = key(note.midi);
      const index = zones.findIndex(
        ({ keys: [low, high] }) => midi >= low && midi <= high,
      );
      if (index < 0) {
        return [];
      }
      const zone = zones[index];
      const drift = wobble && ((hit * 0.618) % 1) * 2 - 1;
      return [
        {
          ...PLAIN,
          sample: samples[index],
          rate: 2 ** ((midi - zone.root + drift * wobble) / 12),
          gain: zone.gain * note.gain,
          attack: zone.attack,
          decay: zone.decay,
          sustain: zone.sustain,
          release: note.muted && !zone.oneShot ? 0.05 : zone.release,
          oneShot: zone.oneShot,
          choke: zone.choke,
        },
      ];
    },
  };
}
