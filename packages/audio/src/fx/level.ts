/** The presets expect the hardest strums to peak here on the input meter, dB. */
export const REFERENCE_PEAK_DB = -10;

const MOST_CUT_DB = -30;
const MOST_BOOST_DB = 36;

/**
 * Input gain that brings an instrument to the level the presets were made at. Ask for a few hard
 * strums, keep the highest `input` of the meter and give it here with the gain it was read at.
 */
export function suggestInputGainDb(peak: number, currentGainDb = 0): number {
  // Silence says nothing about the instrument.
  if (!(peak > 1e-4)) return currentGainDb;
  const gain = currentGainDb + REFERENCE_PEAK_DB - 20 * Math.log10(peak);
  return Math.min(MOST_BOOST_DB, Math.max(MOST_CUT_DB, gain));
}
