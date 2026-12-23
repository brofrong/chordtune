import type { SoundId } from "../band/sounds";
import { synthInstrument } from "../band/synth-instruments";
import type { Instrument } from "../band/tone";

/** Instruments for the sounds of a song. */
export async function loadInstruments(
  sounds: ReadonlySet<SoundId>,
): Promise<Map<SoundId, Instrument>> {
  return new Map([...sounds].map((sound) => [sound, synthInstrument(sound)]));
}
