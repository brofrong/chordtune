import type { Rig } from "@chordtune/audio";
import { useState } from "react";

import type { OwnTone } from "@/features/processor/own-tones";
import { useOwnTones } from "@/features/processor/use-own-tones";

const signature = (tones: readonly OwnTone[]) =>
  tones.map(({ id, updatedAt }) => `${id}:${updatedAt}`).join();

export type Rigs = {
  tones: readonly OwnTone[];
  byId: Readonly<Record<string, Rig>>;
};

const rigsOf = (tones: readonly OwnTone[]): Rigs => ({
  tones,
  byId: Object.fromEntries(tones.map(({ id, rig }) => [id, rig])),
});

/** The player's own tones. The same object until one changes, or the band would load anew. */
export function useRigs(): Rigs {
  const { tones } = useOwnTones();
  const [rigs, setRigs] = useState(() => rigsOf(tones));
  if (signature(rigs.tones) !== signature(tones)) {
    setRigs(rigsOf(tones));
  }
  return rigs;
}
