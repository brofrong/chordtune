import type { ArrangementView } from "@/lib/trpc";

const plain = (text: string) =>
  text.toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ").trim();

/** Chords and marks out of the way, so a line of lyrics matches across them. */
const words = (content: string) => plain(content.replace(/\$\{[^}]*\}/g, ""));

/** The search of the device's own songs: every word in the title, the artist or the text. */
export function findLocal(
  songs: readonly ArrangementView[],
  q: string,
): ArrangementView[] {
  const wanted = plain(q).split(" ").filter(Boolean);
  if (wanted.length === 0) {
    return [...songs];
  }
  const named: ArrangementView[] = [];
  const sung: ArrangementView[] = [];
  for (const song of songs) {
    const name = plain(`${song.artist.name} ${song.song.title}`);
    if (wanted.every((word) => name.includes(word))) {
      named.push(song);
    } else if (words(song.content).includes(wanted.join(" "))) {
      sung.push(song);
    }
  }
  return [...named, ...sung];
}
