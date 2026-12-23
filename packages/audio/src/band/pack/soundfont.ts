/** Reads what the pack builder needs of a SoundFont 2 file. Runs in Bun only. */

const GEN = {
  startOffset: 0,
  endOffset: 1,
  loopStartOffset: 2,
  loopEndOffset: 3,
  startCoarse: 4,
  filterHz: 8,
  endCoarse: 12,
  pan: 17,
  attack: 34,
  decay: 36,
  sustain: 37,
  release: 38,
  instrument: 41,
  keyRange: 43,
  velocityRange: 44,
  loopStartCoarse: 45,
  attenuation: 48,
  loopEndCoarse: 50,
  coarseTune: 51,
  fineTune: 52,
  sample: 53,
  sampleModes: 54,
  exclusiveClass: 57,
  rootKey: 58,
} as const;

type Generators = Map<number, number>;
type Range = readonly [number, number];

/** One recording as a preset uses it on some keys. */
export type Zone = {
  keys: Range;
  velocities: Range;
  sample: {
    name: string;
    rate: number;
    samples: Int16Array;
    /** Sample positions, or null for a sound that ends by itself. */
    loop: Range | null;
  };
  /** The key at which the recording plays at its own speed; may be fractional. */
  root: number;
  /** Seconds; `sustain` is a share of the full level. */
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  gain: number;
  pan: number;
  filterHz: number;
  exclusiveClass: number;
};

export type SoundFont = {
  zones(bank: number, program: number): Zone[];
};

export function readSoundFont(bytes: Uint8Array): SoundFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number, length: number) => {
    const raw = new TextDecoder("latin1").decode(
      bytes.subarray(at, at + length),
    );
    const end = raw.indexOf("\0");
    return end < 0 ? raw : raw.slice(0, end);
  };
  const chunks = new Map<string, { at: number; length: number }>();
  const walk = (from: number, to: number) => {
    for (let at = from; at + 8 <= to;) {
      const id = text(at, 4);
      const length = view.getUint32(at + 4, true);
      if (id === "LIST" || id === "RIFF") {
        walk(at + 12, at + 8 + length);
      } else {
        chunks.set(id, { at: at + 8, length });
      }
      at += 8 + length + (length & 1);
    }
  };
  walk(0, bytes.length);
  const records = <T>(
    id: string,
    size: number,
    read: (at: number) => T,
  ): T[] => {
    const chunk = chunks.get(id);
    if (!chunk) throw new Error(`no ${id} in the file`);
    return Array.from({ length: Math.floor(chunk.length / size) }, (_, i) =>
      read(chunk.at + i * size),
    );
  };
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const presets = records("phdr", 38, (at) => ({
    program: u16(at + 20),
    bank: u16(at + 22),
    bag: u16(at + 24),
  }));
  const instruments = records("inst", 22, (at) => u16(at + 20));
  const bags = { p: records("pbag", 4, u16), i: records("ibag", 4, u16) };
  const generator = (at: number) => [u16(at), at + 2] as const;
  const generators = {
    p: records("pgen", 4, generator),
    i: records("igen", 4, generator),
  };
  const headers = records("shdr", 46, (at) => ({
    name: text(at, 20),
    start: u32(at + 20),
    end: u32(at + 24),
    loopStart: u32(at + 28),
    loopEnd: u32(at + 32),
    rate: u32(at + 36),
    key: view.getUint8(at + 40),
    correction: view.getInt8(at + 41),
  }));
  const smpl = chunks.get("smpl");
  if (!smpl) throw new Error("no samples in the file");

  const isRange = (id: number) =>
    id === GEN.keyRange || id === GEN.velocityRange;
  /** Zones of a preset or an instrument, with the global zone spread over the others. */
  const zonesOf = (kind: "p" | "i", from: number, to: number) => {
    const last = kind === "p" ? GEN.instrument : GEN.sample;
    let global: Generators = new Map();
    const zones: Generators[] = [];
    for (let bag = from; bag < to; bag++) {
      const own: Generators = new Map();
      for (let g = bags[kind][bag]; g < bags[kind][bag + 1]; g++) {
        const [id, at] = generators[kind][g];
        own.set(
          id,
          isRange(id) || id === last ? u16(at) : view.getInt16(at, true),
        );
      }
      if (own.has(last)) {
        zones.push(new Map([...global, ...own]));
      } else if (bag === from) {
        global = own;
      }
    }
    return zones;
  };
  const range = (zone: Generators, id: number): Range => {
    const value = zone.get(id);
    return value === undefined ? [0, 127] : [value & 255, value >> 8];
  };
  const both = (a: Range, b: Range): Range => [
    Math.max(a[0], b[0]),
    Math.min(a[1], b[1]),
  ];

  return {
    zones(bank, program) {
      const index = presets.findIndex(
        (preset) => preset.bank === bank && preset.program === program,
      );
      if (index < 0) throw new Error(`no preset ${bank}:${program}`);
      const result: Zone[] = [];
      for (const outer of zonesOf(
        "p",
        presets[index].bag,
        presets[index + 1].bag,
      )) {
        const instrument = outer.get(GEN.instrument) ?? 0;
        for (const inner of zonesOf(
          "i",
          instruments[instrument],
          instruments[instrument + 1],
        )) {
          const keys = both(
            range(outer, GEN.keyRange),
            range(inner, GEN.keyRange),
          );
          const velocities = both(
            range(outer, GEN.velocityRange),
            range(inner, GEN.velocityRange),
          );
          if (keys[0] > keys[1] || velocities[0] > velocities[1]) {
            continue;
          }
          const value = (id: number, initial = 0) =>
            (inner.get(id) ?? initial) + (outer.get(id) ?? 0);
          const seconds = (id: number) => 2 ** (value(id, -12000) / 1200);
          const header = headers[inner.get(GEN.sample) ?? 0];
          const start =
            header.start +
            value(GEN.startOffset) +
            32768 * value(GEN.startCoarse);
          const end =
            header.end + value(GEN.endOffset) + 32768 * value(GEN.endCoarse);
          const loop: Range = [
            header.loopStart +
              value(GEN.loopStartOffset) +
              32768 * value(GEN.loopStartCoarse) -
              start,
            header.loopEnd +
              value(GEN.loopEndOffset) +
              32768 * value(GEN.loopEndCoarse) -
              start,
          ];
          const root = inner.get(GEN.rootKey) ?? -1;
          result.push({
            keys,
            velocities,
            sample: {
              name: header.name,
              rate: header.rate,
              samples: new Int16Array(
                bytes.slice(smpl.at + start * 2, smpl.at + end * 2).buffer,
              ),
              loop: value(GEN.sampleModes) & 1 ? loop : null,
            },
            root:
              (root < 0 ? header.key : root) -
              header.correction / 100 -
              value(GEN.coarseTune) -
              value(GEN.fineTune) / 100,
            attack: seconds(GEN.attack),
            decay: seconds(GEN.decay),
            sustain: 10 ** (-value(GEN.sustain) / 200),
            release: seconds(GEN.release),
            // Every player of the format follows the hardware here: 0.4 of what is written.
            gain: 10 ** ((-value(GEN.attenuation) * 0.4) / 200),
            pan: value(GEN.pan) / 500,
            filterHz: 8.176 * 2 ** (value(GEN.filterHz, 13500) / 1200),
            exclusiveClass: value(GEN.exclusiveClass),
          });
        }
      }
      return result;
    },
  };
}
