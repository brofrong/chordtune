const VOWEL = /[аеёиоуыэюяaeiouy]/i;
const LETTER = /[\p{L}\p{M}]/u;
/** Letters that never start a syllable. */
const MUTE = /[ьъ]/i;

/**
 * Where a chord may stand in the words: the starts of words and of their syllables. A letter is a
 * small target and a chord is never played in the middle of a syllable.
 */
export function chordStops(text: string): number[] {
  const stops: number[] = [];
  let i = 0;
  while (i < text.length) {
    if (!/\S/.test(text[i] ?? "")) {
      i++;
      continue;
    }
    const start = i;
    stops.push(start);
    let vowels = 0;
    for (; i < text.length && /\S/.test(text[i] ?? ""); i++) {
      const letter = text[i] ?? "";
      if (!VOWEL.test(letter)) {
        continue;
      }
      vowels++;
      const before = text[i - 1] ?? "";
      const at =
        i > start &&
        LETTER.test(before) &&
        !VOWEL.test(before) &&
        !MUTE.test(before)
          ? i - 1
          : i;
      if (vowels > 1 && at > (stops.at(-1) ?? 0)) {
        stops.push(at);
      }
    }
  }
  return stops.length > 0 ? stops : [0];
}

/** The stop a tapped letter belongs to. */
export function stopAt(text: string, letter: number): number {
  const stops = chordStops(text);
  return stops.findLast((stop) => stop <= letter) ?? stops[0] ?? 0;
}
