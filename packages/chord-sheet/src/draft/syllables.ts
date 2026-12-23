const VOWELS = "аеёиоуыэюяіїєaeiouyáéíóúàèìòùâêîôûäëïöüãõåæø";
const isVowel = (char: string) => VOWELS.includes(char.toLowerCase());
const isLetter = (char: string) => /\p{L}/u.test(char);
/** Letters that never start a syllable on their own. */
const SIGNS = "ьъй";

/**
 * Splits a word where it can be sung apart: `погасли` → `по`, `гас`, `ли`. One consonant goes
 * with the vowel after it, of several the first stays. English is only roughly right, which is
 * enough to place a chord.
 */
export function syllables(word: string): string[] {
  const chars = Array.from(word);
  /** First and last letter of every vowel sound. */
  const vowels: { from: number; to: number }[] = [];
  chars.forEach((char, i) => {
    if (!isVowel(char)) {
      return;
    }
    const last = vowels.at(-1);
    const silentE =
      /e/i.test(char) &&
      last !== undefined &&
      last.to < i - 1 &&
      !chars.slice(i + 1).some(isLetter);
    // `ou`, `ea`: neighbours are one sound in Latin script, two in Cyrillic.
    if (last && last.to === i - 1 && /[a-z]/i.test(char)) {
      last.to = i;
    } else if (!silentE) {
      vowels.push({ from: i, to: i });
    }
  });
  const cuts = vowels.slice(1).map(({ from: vowel }, i) => {
    const before = vowels[i]?.to ?? 0;
    const between = vowel - before - 1;
    let cut = between < 2 ? vowel - between : before + 2;
    while (cut < vowel && SIGNS.includes((chars[cut] ?? "").toLowerCase())) {
      cut++;
    }
    return cut;
  });
  const parts: string[] = [];
  let from = 0;
  for (const cut of [...cuts, chars.length]) {
    parts.push(chars.slice(from, cut).join(""));
    from = cut;
  }
  return parts.filter(Boolean);
}
