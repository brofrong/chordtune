/**
 * Types of `@chordtune/audio/rig` for the API, which is checked with stricter options than the
 * audio code: a declaration file keeps the sources out of its check.
 */
export type Rig = { version: 1; tempo: number; chain: unknown[] };

export declare class RigError extends Error {}

/** Throws `RigError` when the value is not a rig; moves numbers into range. */
export declare function parseRig(input: unknown): Rig;
