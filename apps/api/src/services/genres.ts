/** Our own short list: sources know hundreds of genres, a reader needs a dozen. */
export const GENRES = [
  "russian-rock",
  "rock",
  "punk",
  "metal",
  "alternative",
  "indie",
  "bard",
  "folk",
  "chanson",
  "pop",
  "rap",
  "electronic",
  "blues",
  "jazz",
  "country",
  "reggae",
  "classical",
] as const;
export type Genre = (typeof GENRES)[number];

/** Words of genre names, English and Russian: «horror punk» and «фолк-панк» are both punk. */
const WORDS: [Genre, RegExp][] = [
  ["russian-rock", /russian rock|русский рок/],
  // «барокко» is not rock; post-punk and new wave are closer to it than to punk.
  [
    "rock",
    /rock|(?<![а-яё])рок(?![а-яё])|new wave|post-punk|пост-панк|нью-вейв/,
  ],
  ["punk", /(?<!post-|cyber)punk|(?<!пост-|кибер)панк/],
  ["metal", /metal|метал/],
  ["alternative", /alternative|grunge|альтернатив|гранж/],
  ["indie", /indie|(?<![а-яё])инди(?![а-яё])/],
  ["bard", /\bbard|author'?s? song|бардов|авторская песня/],
  ["folk", /folk|фолк|народн/],
  ["chanson", /russian chanson|blatnaya|русский шансон|блатная/],
  ["pop", /pop\b|popular music|(?<![а-яё])поп|estrada|эстрад/],
  ["rap", /\brap\b|hip[ -]?hop|\btrap\b|рэп|хип-хоп|трэп/],
  ["electronic", /electro|techno|\bhouse\b|электро|техно/],
  ["blues", /blues|блюз/],
  ["jazz", /jazz|джаз/],
  ["country", /country|кантри/],
  ["reggae", /reggae|\bska\b|регги|(?<![а-яё])ска(?![а-яё])/],
  ["classical", /classical|классическая/],
];

/** Our genres for names of genres from outside, in the order of our list. */
export function genresByName(names: readonly string[]): Genre[] {
  const all = names.map((name) => name.toLowerCase());
  return GENRES.filter((genre) =>
    WORDS.some(
      ([id, words]) => id === genre && all.some((name) => words.test(name)),
    ),
  );
}

const DEEZER: Record<number, Genre> = {
  84: "country",
  85: "alternative",
  98: "classical",
  106: "electronic",
  113: "electronic",
  116: "rap",
  129: "jazz",
  132: "pop",
  144: "reggae",
  152: "rock",
  153: "blues",
  464: "metal",
  466: "folk",
};
/** An album or two of another genre is not what the artist plays. */
const MIN_SHARE = 0.25;

/** The genres of a good part of the artist's albums on Deezer. */
export function genresOfAlbums(genreIds: readonly number[]): Genre[] {
  const known = genreIds.flatMap((id) => DEEZER[id] ?? []);
  return GENRES.filter(
    (genre) =>
      known.filter((item) => item === genre).length >
      Math.max(0, known.length * MIN_SHARE - Number.EPSILON),
  );
}

const ROCK: readonly Genre[] = ["rock", "punk", "alternative", "indie"];

/** Rock sung in Russian is a genre of its own here, whatever the source calls it. */
export function withRussianRock(
  genres: readonly Genre[],
  russian: boolean,
): Genre[] {
  const all = new Set(genres);
  if (russian && ROCK.some((genre) => all.has(genre))) {
    all.add("russian-rock");
  }
  return GENRES.filter((genre) => all.has(genre));
}

/** Whether the text is Russian: mostly Cyrillic, without letters of its neighbours. */
export function isRussian(text: string): boolean {
  const cyrillic = text.match(/[а-яё]/gi)?.length ?? 0;
  const latin = text.match(/[a-z]/gi)?.length ?? 0;
  const foreign = text.match(/[іїєґў]/gi)?.length ?? 0;
  return cyrillic > latin && foreign < cyrillic / 100;
}
