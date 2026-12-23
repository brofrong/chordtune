const VOWELS = "аеёиоуыэюяіїєaeiouyáéíóúàèìòùâêîôûäëïöüãõåæø";
const isVowel = (char: string) => VOWELS.includes(char.toLowerCase());
const isLetter = (char: string) => /\p{L}/u.test(char);
/** Letters that never start a syllable on their own. */
const SIGNS = "ьъй";

/**
 * Splits a word where it can be sung apart: `погасли` → `по`, `га`, `сли`. One consonant goes
 * with the vowel after it, of several the first stays. English is only roughly right, which is
 * enough to place a chord.
 */
export function syllables(word: string): string[] {
  const chars = Array.from(word);
  const vowels: number[] = [];
  chars.forEach((char, i) => {
    // `ou`, `ea`: neighbours are one sound in Latin script, two in Cyrillic.
    const joined = vowels.at(-1) === i - 1 && /[a-z]/i.test(char);
    const silentE =
      /e/i.test(char) &&
      vowels.length > 0 &&
      !chars.slice(i + 1).some(isLetter) &&
      !isVowel(chars[i - 1] ?? "");
    if (isVowel(char) && !joined && !silentE) {
      vowels.push(i);
    } else if (isVowel(char) && joined) {
      vowels[vowels.length - 1] = i;
    }
  });
  const cuts = vowels.slice(1).map((vowel, i) => {
    const before = vowels[i] ?? 0;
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
