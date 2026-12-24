import type { SongPart } from "@chordtune/chord-sheet";

import { guitarInstrument } from "../band/pack/guitar";
import { packInstrument, readPack } from "../band/pack/pack";
import { PACK_SOUNDS } from "../band/pack/sounds";
import { PACK_FILES, type PackName } from "../band/packs.generated";
import { type SoundId, soundOf } from "../band/sounds";
import { synthInstrument } from "../band/synth-instruments";
import type { Instrument } from "../band/tone";

const FOLDER = "/band/";
const CACHE = "chordtune-band";
/** A song does not wait longer for its samples; made-up sounds play until the next start. */
const PATIENCE_MS = 6000;

const packs = new Map<PackName, Promise<Uint8Array>>();

const urlOf = (pack: PackName) => FOLDER + PACK_FILES[pack];

/** Files of `/band/` that the parts sound with, to keep a song for playing offline. */
export function bandSoundUrls(
  parts: readonly Pick<SongPart, "instrument" | "program">[],
): string[] {
  const urls = parts.flatMap((part) => {
    const pack = PACK_SOUNDS[soundOf(part)]?.pack;
    return pack ? [urlOf(pack)] : [];
  });
  return [...new Set(urls)];
}

/** Fetches the sounds of the parts and keeps them on the device. */
export async function keepBandSounds(
  parts: readonly Pick<SongPart, "instrument" | "program">[],
): Promise<void> {
  await Promise.all(
    parts.map(async (part) => {
      const pack = PACK_SOUNDS[soundOf(part)]?.pack;
      if (pack) {
        await loadPack(pack);
      }
    }),
  );
}

function loadPack(name: PackName): Promise<Uint8Array> {
  let pack = packs.get(name);
  if (!pack) {
    pack = fetchPack(urlOf(name));
    packs.set(name, pack);
    // Let the next song try again.
    pack.catch(() => packs.delete(name));
  }
  return pack;
}

/**
 * The name of a file changes with its content, so what is once on the device is never asked for
 * again. The cache is missing on plain http and may be full or forbidden.
 */
async function fetchPack(url: string): Promise<Uint8Array> {
  const cache = await globalThis.caches?.open(CACHE).catch(() => null);
  const kept = await cache?.match(url).catch(() => undefined);
  if (kept) {
    return new Uint8Array(await kept.arrayBuffer());
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: ${response.status}`);
  }
  await cache?.put(url, response.clone()).catch(() => undefined);
  return new Uint8Array(await response.arrayBuffer());
}

/** Instruments for the sounds of a song. Never fails: a made-up sound stands in. */
export async function loadInstruments(
  sounds: ReadonlySet<SoundId>,
): Promise<Map<SoundId, Instrument>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PATIENCE_MS);
  });
  const found = await Promise.all(
    [...sounds].map(async (sound): Promise<[SoundId, Instrument]> => {
      const recorded = PACK_SOUNDS[sound];
      const bytes =
        recorded &&
        (await Promise.race([loadPack(recorded.pack), late]).catch(() => null));
      return [
        sound,
        bytes && recorded
          ? sound === "guitar" || sound === "electric"
            ? guitarInstrument(sound, readPack(bytes))
            : packInstrument(recorded.pack, readPack(bytes), recorded)
          : synthInstrument(sound),
      ];
    }),
  );
  clearTimeout(timer);
  return new Map(found);
}
