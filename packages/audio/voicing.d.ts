// The API checks indexed access more strictly than this package does, so it gets the signature
// alone instead of the source.
export declare function voicingsFor(
  raw: string,
  strings?: readonly number[],
  options?: { limit?: number },
): { frets: readonly (number | null)[]; cost: number; barre: boolean }[];
