import type { SongDoc } from "@chordtune/chord-sheet";

export type ChordWords = Map<string, string[]>;
export const wordsKey = (section: number, line: number, item: number) =>
  `${section}:${line}:${item}`;

/**
 * What is sung over each chord, a text per bar it is held: the words after it up to the next
 * chord, on through the line break. A word cut by a chord change gets a hyphen.
 */
export function chordWords(doc: SongDoc): ChordWords {
  const words: ChordWords = new Map();
  doc.sections.forEach(({ lines }, section) => {
    let pickup = "";
    let sung: string[] | null = null;
    lines.forEach((line, l) => {
      if (line.type !== "line") return;
      const { items } = line;
      items.forEach((item, i) => {
        if (item.type === "chord") {
          const rest = items[i + 1];
          const before = items[i - 1];
          if (
            sung &&
            before?.type === "text" &&
            rest?.type === "text" &&
            /\p{L}$/u.test(before.text) &&
            /^\p{L}/u.test(rest.text)
          ) {
            sung[sung.length - 1] += "-";
          }
          sung = [pickup];
          pickup = "";
          words.set(wordsKey(section, l, i), sung);
        } else if (item.type === "text") {
          if (sung) sung[sung.length - 1] += item.text;
          else pickup += item.text;
        } else if (item.type === "bar" && sung) {
          // A bar with only words holds the chord for one bar more.
          const next = items.slice(i + 1);
          const end = next.findIndex(({ type }) => type === "bar");
          const group = end < 0 ? next : next.slice(0, end);
          if (
            group.some((it) => it.type === "text" && it.text.trim()) &&
            !group.some((it) => it.type === "chord")
          ) {
            sung.push("");
          }
        }
      });
      if (sung) sung[sung.length - 1] += " ";
      else pickup += " ";
    });
  });
  for (const texts of words.values()) {
    texts.forEach((text, i) => {
      texts[i] = text.replace(/\s+/g, " ").trim();
    });
  }
  return words;
}
