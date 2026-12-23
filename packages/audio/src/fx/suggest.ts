import { type PresetPart, RIG_PRESETS, type RigPreset } from "./presets";

export type PresetQuery = {
  artist: string;
  song?: string;
  /** The name of a track or a part, in either language: "Solo guitar", "бас", "acoustic". */
  instrument?: string;
};

export type PresetSuggestion = {
  preset: RigPreset;
  /** Made for this very song, for the artist, or only for the instrument. */
  reason: "song" | "artist" | "instrument";
};

const LETTERS: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sh",
  ъ: "",
  ы: "i",
  ь: "",
  э: "e",
  ю: "iu",
  я: "ia",
};

/** Names people write in ways no rule would connect. */
const ALIASES: Record<string, readonly string[]> = {
  Кино: ["Виктор Цой", "Цой", "Viktor Tsoy", "Victor Tsoi"],
  Сплин: ["Splean"],
  "Би-2": ["B-2", "Bi2", "Б2", "Би два"],
  Земфира: ["Zemfira Ramazanova", "Земфира Рамазанова"],
  Lumen: ["Люмен"],
  "AC/DC": ["АС/DC", "АС/ДС", "Эйси Диси", "ACDC"],
  U2: ["Ю2", "Ю Ту", "You Too"],
  "The Police": ["Полис", "Полиция"],
  "Red Hot Chili Peppers": ["RHCP", "Ред Хот Чили Пепперс", "Перцы"],
  "Guns N' Roses": ["Guns and Roses", "Ганз н Роузес", "Ганс энд Роузес"],
  Nirvana: ["Нирвана"],
  "Pink Floyd": ["Пинк Флойд"],
  "The Beatles": ["Битлз", "Битлы"],
  Radiohead: ["Радиохед"],
  "Король и Шут": ["КиШ", "Korol i Shut", "Korol' i Shut"],
  "Гражданская Оборона": ["ГрОб", "Grob", "Егор Летов"],
  "Наутилус Помпилиус": ["Наутилус", "Nautilus"],
  "Молчат Дома": ["Molchat Doma"],
  "Jimi Hendrix": ["The Jimi Hendrix Experience", "Джими Хендрикс"],
  "Black Sabbath": ["Блэк Саббат"],
  "Green Day": ["Грин Дэй"],
  "Linkin Park": ["Линкин Парк"],
  Rammstein: ["Рамштайн"],
  Queen: ["Квин"],
  "Чиж & Co": ["Чиж", "Сергей Чиграков"],
};

/**
 * A spelling-proof form: «Металлика» and "Metallica", «Земфира» and "Zemphira" come out alike.
 */
export function soundKey(name: string): string {
  const latin = name
    .toLowerCase()
    .normalize("NFC")
    .replace(/\p{L}/gu, (letter) => LETTERS[letter] ?? letter)
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  return latin
    .replace(/['’`"«»]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(the|gruppa|band) (?=.)/, "")
    .split(" ")
    .map(wordKey)
    .join(" ");
}

function wordKey(word: string): string {
  return word
    .replace(/shch|sch/g, "sh")
    .replace(/kh/g, "h")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c(?!h)/g, "k")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/w/g, "v")
    .replace(/oo/g, "u")
    .replace(/ee/g, "i")
    .replace(/[yj]/g, "i")
    .replace(/(.)\1+/g, "$1")
    .replace(/(?<=..)e$/, "");
}

/** How many letters to change, stopping early past the limit. */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length];
}

/** Equal, or a typo or two apart when the names are long enough for that to be safe. */
function alike(a: string, b: string): boolean {
  const [x, y] = [a.replaceAll(" ", ""), b.replaceAll(" ", "")];
  if (!x || !y) return false;
  const typos = Math.floor(Math.min(x.length, y.length) / 6);
  return x === y || (typos > 0 && distance(x, y, typos) <= typos);
}

function sameArtist(given: string, known: string): boolean {
  const names = [known, ...(ALIASES[known] ?? [])].map(soundKey);
  // «Кино (Виктор Цой)», "Metallica & San Francisco Symphony".
  const parts = [
    given,
    ...given.split(/[(),;&+]|\s(?:feat\.?|ft\.?|и|and)\s/i),
  ];
  return parts.some((part) => {
    const key = soundKey(part);
    return names.some((name) => alike(key, name));
  });
}

function sameSong(given: string, known: string): boolean {
  // "(Remastered 2011)", " - Live".
  const bare = given.replace(/\(.*?\)|\[.*?\]|\s[-–—]\s.*$/g, "");
  return [given, bare].some((name) => alike(soundKey(name), soundKey(known)));
}

type Part = PresetPart | "acoustic" | null;

/** Which part a track plays, judging by its name. */
export function partOfInstrument(instrument = ""): Part {
  const name = instrument.toLowerCase();
  if (/bass|бас(?!ов)|basov/.test(name)) return "bass";
  if (/lead|solo|соло|проигрыш/.test(name)) return "lead";
  if (/acoust|акуст|nylon|steel|нейлон/.test(name)) return "acoustic";
  if (/rhythm|ritm|ритм/.test(name)) return "rhythm";
  return null;
}

const FALLBACK: Record<"guitar" | PresetPart | "acoustic", readonly string[]> =
  {
    guitar: ["clean", "crunch", "classic-rock", "metal", "clean-chorus"],
    rhythm: ["crunch", "clean", "classic-rock", "metal"],
    lead: ["rock-lead", "blues-lead", "metal-lead"],
    acoustic: ["acoustic", "clean"],
    bass: ["bass-clean", "bass-drive", "bass-vintage"],
  };

/**
 * Presets for a song, best first, never empty: those made for it, then those of the artist, then
 * the usual ones for the instrument.
 */
export function suggestPresets(
  { artist, song = "", instrument }: PresetQuery,
  limit = 5,
): PresetSuggestion[] {
  const part = partOfInstrument(instrument);
  const wanted = part === "bass" ? "bass" : "guitar";
  const found: (PresetSuggestion & { score: number })[] = [];
  for (const preset of RIG_PRESETS) {
    if (preset.instrument !== wanted) continue;
    let best = 0;
    let bySong = false;
    for (const match of preset.match) {
      if (!sameArtist(artist, match.artist)) continue;
      const songFits = Boolean(match.song && sameSong(song, match.song));
      let score = songFits ? 8 : match.song ? 1 : 4;
      if (match.part && part) {
        // The other part of the right song is still closer than another song.
        score += match.part === part ? 3 : -3.5;
      } else if (match.part) {
        score -= match.part === "lead" ? 1 : 0.5;
      }
      if (score > best) {
        best = score;
        bySong = songFits;
      }
    }
    if (best > 0) {
      found.push({
        preset,
        reason: bySong ? "song" : "artist",
        score: best,
      });
    }
  }
  found.sort((a, b) => b.score - a.score);
  // An acoustic part is acoustic whoever plays it.
  const usual = FALLBACK[part ?? "guitar"].map((id) => ({
    preset: RIG_PRESETS.find((preset) => preset.id === id)!,
    reason: "instrument" as const,
  }));
  const named = found.map(({ preset, reason }) => ({ preset, reason }));
  const all = part === "acoustic" ? [...usual, ...named] : [...named, ...usual];
  return all
    .filter(
      ({ preset }, i) =>
        all.findIndex((other) => other.preset === preset) === i,
    )
    .slice(0, limit);
}
