import { arrange } from "../band/arrange";
import { MIX, volumeGain } from "../band/mix";
import { perform } from "../band/perform";
import { rigOf } from "../band/sounds";
import type { BandNote, BandSong } from "../band/types";
import { createBandMixer, type MixerTrack } from "./band-mixer";
import { loadInstruments } from "./band-sounds";

/** Falls on a border of the 128-frame blocks at 48 kHz, where rendering can pause. */
const SLICE_SEC = 2;
const EPSILON = 1e-6;

export type RenderOptions = {
  /** Bars. */
  from?: number;
  to?: number;
  /** Tracks to hear; without it all that are not muted. */
  only?: readonly string[];
  sampleRate?: number;
  /** For the last notes to die away. */
  tailSec?: number;
  /** Hear the stand-ins for the amps. */
  liteRigs?: boolean;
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
    liteRigs = false,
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
  const channels: { channel: MixerTrack; notes: readonly BandNote[] }[] = [];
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
    await channel.setRig(rigOf(song, preset), liteRigs);
    channels.push({ channel, notes: perform(notes, sound) });
  }
  /** Notes are handed over a slice at a time, or thousands of waiting ones slow it to a crawl. */
  const hand = (slice: number) => {
    const at = start + slice * SLICE_SEC;
    const until = Math.min(at + SLICE_SEC, end);
    for (const { channel, notes } of channels) {
      notes.forEach((note, i) => {
        if (note.time >= at - EPSILON && note.time < until - EPSILON) {
          channel.play(note, i, {
            when: Math.max(0, note.time - start),
            end: Math.min(note.end, end) - start,
            speed: 1,
          });
        }
      });
    }
  };
  hand(0);
  for (let slice = 1; slice * SLICE_SEC < end - start; slice++) {
    void context.suspend(slice * SLICE_SEC).then(() => {
      hand(slice);
      return context.resume();
    });
  }
  return context.startRendering();
}
