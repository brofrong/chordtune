import { arrange } from "../band/arrange";
import { MIX, volumeGain } from "../band/mix";
import type { BandSong } from "../band/types";
import { createBandMixer } from "./band-mixer";
import { loadInstruments } from "./band-sounds";

export type RenderOptions = {
  /** Bars. */
  from?: number;
  to?: number;
  /** Tracks to hear; without it all that are not muted. */
  only?: readonly string[];
  sampleRate?: number;
  /** For the last notes to die away. */
  tailSec?: number;
};

/**
 * The band as the player plays it, through the same nodes, but as fast as the machine can. For
 * measuring the mix and for saving a song to a file.
 */
export async function renderBand(
  song: BandSong,
  {
    from = 0,
    to = Infinity,
    only,
    sampleRate = 48000,
    tailSec = 2,
  }: RenderOptions = {},
): Promise<AudioBuffer> {
  const { time, tracks } = arrange(song);
  const start = time.clock.secAtBar(from);
  const end = time.clock.secAtBar(Math.min(to, time.clock.durationBars));
  const context = new OfflineAudioContext(
    2,
    Math.ceil((end - start + tailSec) * sampleRate),
    sampleRate,
  );
  const heard = tracks.filter(({ id, muted }) =>
    only ? only.includes(id) : !muted,
  );
  const instruments = await loadInstruments(
    new Set(heard.map(({ sound }) => sound)),
  );
  const mixer = createBandMixer(context);
  for (const { sound, pan, volume, preset, level, notes } of heard) {
    const instrument = instruments.get(sound);
    if (!instrument) {
      continue;
    }
    const channel = mixer.addTrack({
      instrument,
      pan,
      ...MIX[sound],
      trim: MIX[sound].trim * level,
    });
    channel.setGain(volumeGain(volume));
    await channel.setRig(preset);
    notes.forEach((note, i) => {
      if (note.time >= start - 1e-6 && note.time < end - 1e-6) {
        channel.play(note, i, {
          when: Math.max(0, note.time - start),
          end: Math.min(note.end, end) - start,
          speed: 1,
        });
      }
    });
  }
  return context.startRendering();
}
