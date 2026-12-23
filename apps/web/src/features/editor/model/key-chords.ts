import {
  chordTones,
  parseChord,
  pitchClass,
  type SongDoc,
  spellingOf,
  transposeChord,
} from "@chordtune/chord-sheet";

/** Chords of a major key by the root, with the flat seventh songs like so much. */
const MAJOR = ["C", "Dm", "Em", "F", "G", "Am", "Bb"];
/** The same for a minor key from A, with the major dominant. */
const MINOR = ["Am", "C", "Dm", "Em", "E", "F", "G"];

type Key = { root: number; minor: boolean };

export function parseKey(text: string): Key | null {
  const chord = parseChord(text.trim());
  if (!chord) {
    return null;
  }
  return {
    root: pitchClass(chord.root),
    minor: chordTones(chord).intervals.includes(3),
  };
}

function scale({ root, minor }: Key, doc: SongDoc): string[] {
  const from = minor ? 9 : 0;
  return (minor ? MINOR : MAJOR).map((chord) =>
    transposeChord(chord, (root - from + 12) % 12, spellingOf(doc)),
  );
}

const sound = (raw: string) => {
  const chord = parseChord(raw);
  if (!chord) {
    return null;
  }
  const { root, intervals } = chordTones(chord);
  return `${root}${intervals.includes(3) ? "m" : ""}`;
};

/** The key whose chords cover the song best; its first chord decides between relatives. */
export function guessKey(chords: readonly string[]): Key | null {
  const heard = chords.map(sound).filter((s) => s !== null);
  if (heard.length === 0) {
    return null;
  }
  let best: { key: Key; score: number } | null = null;
  for (let root = 0; root < 12; root++) {
    for (const minor of [false, true]) {
      const key = { root, minor };
      const own = new Set(scale(key, { meta: {}, sections: [] }).map(sound));
      const tonic = `${root}${minor ? "m" : ""}`;
      const score =
        heard.filter((s) => own.has(s)).length * 2 +
        (heard[0] === tonic ? 1.5 : 0) +
        (heard.at(-1) === tonic ? 1 : 0) +
        (heard.includes(tonic) ? 0.5 : 0);
      if (!best || score > best.score) {
        best = { key, score };
      }
    }
  }
  return best?.key ?? null;
}

/** Chords of the song, the most used first, then the ones of its key that it does not have. */
export function chordChoices(
  doc: SongDoc,
  keyText: string,
): { used: string[]; fitting: string[] } {
  const counts = new Map<string, number>();
  const written: string[] = [];
  for (const section of doc.sections) {
    for (const line of section.lines) {
      for (const item of line.type === "line" ? line.items : []) {
        if (item.type === "chord") {
          written.push(item.chord);
          counts.set(item.chord, (counts.get(item.chord) ?? 0) + 1);
        }
      }
    }
  }
  const used = [...counts].sort((a, b) => b[1] - a[1]).map(([chord]) => chord);
  const key = parseKey(keyText) ?? guessKey(written);
  const heard = new Set(used.map(sound));
  return {
    used,
    fitting: (key ? scale(key, doc) : [...MAJOR]).filter(
      (chord) => !heard.has(sound(chord)),
    ),
  };
}
