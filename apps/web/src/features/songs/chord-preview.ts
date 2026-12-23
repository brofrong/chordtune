const MAX_LETTERS = 10;

/** As many chords as fit beside a title, and how many are left out. */
export function chordPreview(chords: readonly string[]): {
  shown: string[];
  more: number;
} {
  const shown: string[] = [];
  let letters = 0;
  for (const chord of chords) {
    letters += chord.length;
    // The last one may take the place of its own «+1».
    const last = shown.length === chords.length - 1;
    if (shown.length > 0 && letters > MAX_LETTERS + (last ? 2 : 0)) {
      break;
    }
    shown.push(chord);
  }
  return { shown, more: chords.length - shown.length };
}
