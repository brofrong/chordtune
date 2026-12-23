/** Where the pitch is, in semitones from the note, `time` seconds after the attack. */
export type BendPoint = { time: number; semitones: number };

const STEP_SEC = 0.02;
const VIBRATO_HZ = 5.5;
const VIBRATO_SEMITONES = 0.35;
/** The finger settles before it starts to sway. */
const VIBRATO_DELAY_SEC = 0.12;

export function bentAt(bend: readonly BendPoint[], time: number): number {
  const after = bend.findIndex((point) => point.time > time);
  if (after === 0) {
    return bend[0].semitones;
  }
  const from = after === -1 ? bend[bend.length - 1] : bend[after - 1];
  if (!from) {
    return 0;
  }
  const to = after === -1 ? from : bend[after];
  return to.time === from.time
    ? from.semitones
    : from.semitones +
        ((to.semitones - from.semitones) * (time - from.time)) /
          (to.time - from.time);
}

/** Bend and vibrato as playback rates to ramp between, for a note that rings `ringSec`. */
export function pitchCurve(
  {
    bend = [],
    vibrato = false,
  }: { bend?: readonly BendPoint[]; vibrato?: boolean },
  ringSec: number,
): { time: number; rate: number }[] {
  if (!bend.length && !vibrato) {
    return [];
  }
  const end = vibrato ? ringSec : (bend.at(-1)?.time ?? 0);
  const times = new Set(bend.map((point) => point.time));
  for (let i = 0; i * STEP_SEC < end; i++) {
    times.add(i * STEP_SEC);
  }
  return [...times]
    .sort((a, b) => a - b)
    .map((time) => {
      const swaying = time - VIBRATO_DELAY_SEC;
      // A finger can only stretch the string, so the pitch sways above the note.
      const sway =
        vibrato && swaying > 0
          ? (VIBRATO_SEMITONES *
              (1 - Math.cos(2 * Math.PI * VIBRATO_HZ * swaying))) /
            2
          : 0;
      return { time, rate: 2 ** ((bentAt(bend, time) + sway) / 12) };
    });
}
