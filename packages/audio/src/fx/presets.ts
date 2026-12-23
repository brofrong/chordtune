import type { FxParams, FxType } from "./modules";
import { createRig, createSlot, type FxSlot, type Rig } from "./rig";

export type PresetPart = "lead" | "rhythm" | "bass";

/** What a song page looks for. Without a song it fits everything by the artist. */
export type PresetMatch = {
  artist: string;
  song?: string;
  part?: PresetPart;
};

export type PresetGroup =
  "clean" | "drive" | "heavy" | "ambient" | "acoustic" | "bass" | "song";

export type RigPreset = {
  id: string;
  name: { ru: string; en: string };
  /** One line on what it is for. */
  about: { ru: string; en: string };
  group: PresetGroup;
  instrument: "guitar" | "bass";
  match: readonly PresetMatch[];
  rig: Rig;
};

type Preset = Omit<RigPreset, "rig" | "match" | "instrument"> & {
  instrument?: RigPreset["instrument"];
  match?: readonly PresetMatch[];
  tempo?: number;
  chain: readonly FxSlot[];
  /** Brings the preset to the common loudness; measured by `render.ts`. */
  level: number;
};

function preset({
  chain,
  level,
  tempo,
  instrument = "guitar",
  match = [],
  ...rest
}: Preset): RigPreset {
  return {
    ...rest,
    instrument,
    match,
    rig: createRig([...chain, fx("output", { level })], tempo),
  };
}

function fx<T extends FxType>(type: T, params: Partial<FxParams<T>> = {}) {
  return createSlot(type, params) as FxSlot;
}

/** The pedal is on the floor but switched off. */
function off<T extends FxType>(type: T, params: Partial<FxParams<T>> = {}) {
  return createSlot(type, params, { enabled: false }) as FxSlot;
}

/**
 * Set on a real guitar through an interface: with its strums at −10 dB the hum peaks near −50 dB,
 * and touching the strings near −42 dB.
 */
const quietGate = fx("gate", { threshold: -48, release: 250 });
const driveGate = fx("gate", { threshold: -42, release: 160 });
const tightGate = fx("gate", { threshold: -38, release: 70 });

const GENERIC: RigPreset[] = [
  preset({
    id: "clean",
    name: { ru: "Чистый", en: "Clean" },
    about: {
      ru: "Американский комбик и немного пружины",
      en: "An American combo with a little spring",
    },
    group: "clean",
    chain: [
      off("compressor"),
      fx("amp", { voice: "american", gain: 3, bass: 4, middle: 6, treble: 6 }),
      fx("cabinet", { cab: "american-2x12" }),
      fx("reverb", { space: "spring", decay: 1.8, mix: 14 }),
    ],
    level: 6.5,
  }),
  preset({
    id: "clean-chorus",
    name: { ru: "Чистый с хорусом", en: "Clean chorus" },
    about: {
      ru: "Стеклянный звук восьмидесятых для переборов",
      en: "Glassy eighties sound for picking",
    },
    group: "clean",
    match: [
      { artist: "Наутилус Помпилиус" },
      { artist: "The Cure" },
      { artist: "Молчат Дома" },
    ],
    chain: [
      fx("compressor", { threshold: -28, ratio: 3, gain: 3 }),
      fx("amp", { voice: "jazz", gain: 4, bass: 5, middle: 5, treble: 6 }),
      fx("cabinet", { cab: "jazz-2x12" }),
      fx("chorus", { rate: 0.7, depth: 55, mix: 50 }),
      fx("reverb", { space: "plate", decay: 1.8, mix: 14 }),
    ],
    level: 6.5,
  }),
  preset({
    id: "funk",
    name: { ru: "Фанк", en: "Funk" },
    about: {
      ru: "Сжатый и яркий, чтобы каждый удар щёлкал",
      en: "Squeezed and bright, every stroke snaps",
    },
    group: "clean",
    chain: [
      fx("compressor", {
        threshold: -30,
        ratio: 5,
        attack: 12,
        release: 90,
        gain: 6,
      }),
      fx("amp", {
        voice: "american",
        gain: 2.5,
        bass: 3,
        middle: 5,
        treble: 7,
      }),
      fx("cabinet", { cab: "american-2x12", mic: 65 }),
      fx("eq", { lowCut: 110, lowMid: -2, highMid: 2 }),
      fx("reverb", { space: "room", decay: 0.5, mix: 10 }),
    ],
    level: 9,
  }),
  preset({
    id: "auto-wah",
    name: { ru: "Фанк с авто-вау", en: "Auto-wah funk" },
    about: {
      ru: "Фильтр открывается от силы удара",
      en: "The filter opens with your picking",
    },
    group: "clean",
    chain: [
      fx("wah", { mode: "auto", position: 30, sensitivity: 65, resonance: 6 }),
      fx("compressor", { threshold: -26, ratio: 3, gain: 4 }),
      fx("amp", { voice: "american", gain: 3.5, middle: 6 }),
      fx("cabinet", { cab: "american-2x12" }),
    ],
    level: 5,
  }),
  preset({
    id: "jazz",
    name: { ru: "Джаз", en: "Jazz" },
    about: { ru: "Тёмный и круглый", en: "Dark and round" },
    group: "clean",
    chain: [
      fx("amp", { voice: "jazz", gain: 3.5, bass: 6, middle: 6, treble: 3 }),
      fx("cabinet", { cab: "tweed-1x12", mic: 20, highCut: 4500 }),
      fx("reverb", { space: "room", decay: 0.9, mix: 14 }),
    ],
    level: 4.5,
  }),
  preset({
    id: "country",
    name: { ru: "Кантри", en: "Country" },
    about: {
      ru: "Компрессор и короткое эхо",
      en: "Compressor and a slapback echo",
    },
    group: "clean",
    chain: [
      fx("compressor", { threshold: -30, ratio: 6, attack: 18, gain: 6 }),
      fx("amp", { voice: "american", gain: 4, bass: 4, middle: 5, treble: 7 }),
      fx("cabinet", { cab: "american-2x12", mic: 60 }),
      fx("delay", { time: 115, feedback: 8, mix: 22, tone: 6000 }),
      fx("reverb", { space: "spring", decay: 1.4, mix: 12 }),
    ],
    level: 2.5,
  }),
  preset({
    id: "surf",
    name: { ru: "Сёрф", en: "Surf" },
    about: {
      ru: "Мокрая пружина и тремоло",
      en: "Dripping spring and tremolo",
    },
    group: "clean",
    chain: [
      fx("amp", { voice: "american", gain: 4, bass: 4, middle: 5, treble: 7 }),
      fx("cabinet", { cab: "american-2x12", mic: 60 }),
      fx("tremolo", { rate: 5.5, depth: 40 }),
      fx("reverb", { space: "spring", decay: 2.8, mix: 38 }),
    ],
    level: 3.5,
  }),
  preset({
    id: "chime",
    name: { ru: "Звонкий британец", en: "British chime" },
    about: {
      ru: "Перебор и инди: звенит и чуть хрустит от удара",
      en: "Jangle that breaks up when you dig in",
    },
    group: "clean",
    match: [
      { artist: "The Beatles" },
      { artist: "Radiohead", part: "rhythm" },
      { artist: "Би-2" },
      { artist: "Танцы Минус" },
    ],
    chain: [
      fx("compressor", { threshold: -24, ratio: 2.5, gain: 2 }),
      fx("amp", { voice: "chime", gain: 3.5, bass: 4, middle: 5, treble: 6 }),
      fx("cabinet", { cab: "chime-2x12" }),
      fx("delay", { sync: "1/8", feedback: 22, mix: 12, spread: 60 }),
      fx("reverb", { space: "plate", decay: 1.4, mix: 14 }),
    ],
    level: 1,
  }),
  preset({
    id: "blues",
    name: { ru: "Блюз", en: "Blues" },
    about: {
      ru: "На грани перегруза: тихо чисто, громко хрипло",
      en: "On the edge: clean when soft, gritty when hard",
    },
    group: "drive",
    chain: [
      quietGate,
      fx("overdrive", { voice: "blues", drive: 3.5, tone: 5, level: 2 }),
      fx("amp", { voice: "american", gain: 5, bass: 4, middle: 6, treble: 6 }),
      fx("cabinet", { cab: "tweed-1x12" }),
      fx("reverb", { space: "spring", decay: 1.6, mix: 14 }),
    ],
    level: -4,
  }),
  preset({
    id: "blues-lead",
    name: { ru: "Блюзовое соло", en: "Blues lead" },
    about: {
      ru: "Поющая середина и длинная нота",
      en: "Singing middle and long notes",
    },
    group: "drive",
    match: [
      { artist: "Stevie Ray Vaughan", part: "lead" },
      { artist: "Чиж & Co", part: "lead" },
    ],
    chain: [
      quietGate,
      fx("overdrive", { voice: "screamer", drive: 4, tone: 5, level: 6 }),
      fx("amp", { voice: "american", gain: 6, bass: 4, middle: 7, treble: 6 }),
      fx("cabinet", { cab: "american-2x12", mic: 45 }),
      fx("delay", { time: 330, feedback: 20, mix: 12 }),
      fx("reverb", { space: "plate", decay: 1.8, mix: 14 }),
    ],
    level: -10,
  }),
  preset({
    id: "crunch",
    name: { ru: "Кранч", en: "Crunch" },
    about: {
      ru: "Британский усилитель, аккорды ещё разборчивы",
      en: "A British amp with chords still clear",
    },
    group: "drive",
    match: [
      { artist: "ДДТ" },
      { artist: "Чайф" },
      { artist: "Алиса" },
      { artist: "The Rolling Stones" },
      { artist: "Oasis" },
    ],
    chain: [
      driveGate,
      fx("amp", { voice: "british", gain: 3.6, bass: 5, middle: 6, treble: 6 }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("reverb", { space: "room", decay: 0.7, mix: 12 }),
    ],
    level: -3,
  }),
  preset({
    id: "classic-rock",
    name: { ru: "Классический рок", en: "Classic rock" },
    about: { ru: "Риффы семидесятых", en: "Seventies riffs" },
    group: "drive",
    match: [
      { artist: "Led Zeppelin" },
      { artist: "Deep Purple" },
      { artist: "Машина времени" },
      { artist: "Guns N' Roses", part: "rhythm" },
    ],
    chain: [
      driveGate,
      fx("amp", { voice: "british", gain: 5, bass: 5, middle: 7, treble: 6 }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("reverb", { space: "room", decay: 0.9, mix: 14 }),
    ],
    level: -6.5,
  }),
  preset({
    id: "rock-lead",
    name: { ru: "Рок-соло", en: "Rock lead" },
    about: {
      ru: "Плотное соло с эхом",
      en: "Thick lead with an echo",
    },
    group: "drive",
    match: [
      { artist: "Guns N' Roses", part: "lead" },
      { artist: "Queen", part: "lead" },
      { artist: "Deep Purple", part: "lead" },
      { artist: "Чайф", part: "lead" },
      { artist: "ДДТ", part: "lead" },
    ],
    chain: [
      driveGate,
      fx("overdrive", { voice: "screamer", drive: 3, tone: 6, level: 6 }),
      fx("amp", { voice: "british", gain: 6, bass: 5, middle: 7, treble: 6 }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("delay", { time: 400, feedback: 28, mix: 18 }),
      fx("reverb", { space: "plate", decay: 2, mix: 14 }),
    ],
    level: -10,
  }),
  preset({
    id: "punk",
    name: { ru: "Панк", en: "Punk" },
    about: {
      ru: "Громко, прямо, без эффектов",
      en: "Loud, straight, no effects",
    },
    group: "drive",
    match: [
      { artist: "Король и Шут" },
      { artist: "Green Day" },
      { artist: "The Offspring" },
      { artist: "Blink-182" },
      { artist: "Тараканы!" },
      { artist: "Гражданская Оборона" },
      { artist: "Ramones" },
    ],
    chain: [
      driveGate,
      fx("amp", {
        voice: "british",
        gain: 6.5,
        bass: 5,
        middle: 6,
        treble: 7,
        presence: 6,
      }),
      fx("cabinet", { cab: "modern-4x12" }),
      fx("eq", { lowCut: 80 }),
    ],
    level: -8,
  }),
  preset({
    id: "grunge",
    name: { ru: "Гранж", en: "Grunge" },
    about: {
      ru: "Грязная педаль в чистый усилитель",
      en: "A dirty pedal into a clean amp",
    },
    group: "drive",
    match: [
      { artist: "Pearl Jam" },
      { artist: "Soundgarden" },
      { artist: "Alice in Chains" },
      { artist: "7Б" },
    ],
    chain: [
      driveGate,
      fx("distortion", { voice: "rodent", drive: 5.5, tone: 6, level: 3 }),
      fx("amp", { voice: "american", gain: 4, bass: 6, middle: 6, treble: 5 }),
      fx("cabinet", { cab: "modern-4x12" }),
      fx("reverb", { space: "room", decay: 0.8, mix: 9 }),
    ],
    level: -4.5,
  }),
  preset({
    id: "metal",
    name: { ru: "Метал", en: "Metal" },
    about: {
      ru: "Плотный рифф, глушение ладонью остаётся собранным",
      en: "Tight riffs that stay firm under palm mutes",
    },
    group: "heavy",
    match: [
      { artist: "Ария" },
      { artist: "Кипелов" },
      { artist: "Iron Maiden" },
      { artist: "Megadeth" },
      { artist: "Slayer" },
      { artist: "Amatory" },
    ],
    chain: [
      tightGate,
      fx("overdrive", { voice: "screamer", drive: 1, tone: 6, level: 6 }),
      fx("amp", {
        voice: "highgain",
        gain: 5.5,
        bass: 5,
        middle: 4,
        treble: 6,
        presence: 6,
      }),
      fx("cabinet", { cab: "modern-4x12", lowCut: 75, highCut: 9500 }),
    ],
    level: -10,
  }),
  preset({
    id: "metal-lead",
    name: { ru: "Метал-соло", en: "Metal lead" },
    about: {
      ru: "Много усиления, середины и эха",
      en: "Plenty of gain, middle and echo",
    },
    group: "heavy",
    match: [
      { artist: "Ария", part: "lead" },
      { artist: "Кипелов", part: "lead" },
      { artist: "Iron Maiden", part: "lead" },
      { artist: "Megadeth", part: "lead" },
    ],
    chain: [
      tightGate,
      fx("overdrive", { voice: "screamer", drive: 2, tone: 6, level: 6 }),
      fx("amp", {
        voice: "highgain",
        gain: 6.5,
        bass: 5,
        middle: 6.5,
        treble: 6,
      }),
      fx("cabinet", { cab: "modern-4x12", highCut: 9000 }),
      fx("delay", { time: 420, feedback: 32, mix: 20, spread: 50 }),
      fx("reverb", { space: "hall", decay: 2.2, mix: 14 }),
    ],
    level: -11.5,
  }),
  preset({
    id: "low-tuned",
    name: { ru: "Низкий строй", en: "Low tuned" },
    about: {
      ru: "Ню-метал и альтернатива: стена низа без каши",
      en: "Nu metal: a wall of lows without the mud",
    },
    group: "heavy",
    match: [
      { artist: "Rammstein" },
      { artist: "Linkin Park" },
      { artist: "Korn" },
      { artist: "System of a Down" },
      { artist: "Slot" },
      { artist: "Louna" },
      { artist: "Tracktor Bowling" },
    ],
    chain: [
      tightGate,
      fx("eq", { lowCut: 95, highMid: 3, highMidHz: 1500 }),
      fx("amp", {
        voice: "highgain",
        gain: 5.5,
        bass: 6,
        middle: 3,
        treble: 6,
        presence: 6,
      }),
      fx("cabinet", { cab: "modern-4x12", lowCut: 65, highCut: 8500 }),
      fx("eq", { lowMidHz: 320, lowMid: -3, highMidHz: 3200, highMid: 1.5 }),
    ],
    level: -9.5,
  }),
  preset({
    id: "stoner",
    name: { ru: "Фузз", en: "Fuzz" },
    about: {
      ru: "Толстый и мохнатый, как в конце шестидесятых",
      en: "Fat and hairy, late sixties",
    },
    group: "heavy",
    match: [
      { artist: "Jimi Hendrix" },
      { artist: "Black Sabbath" },
      { artist: "Queens of the Stone Age" },
    ],
    chain: [
      driveGate,
      fx("fuzz", { voice: "face", drive: 6, tone: 5 }),
      fx("amp", { voice: "british", gain: 2.8, bass: 5, middle: 6, treble: 5 }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("reverb", { space: "room", decay: 0.9, mix: 12 }),
    ],
    level: -2.5,
  }),
  preset({
    id: "shoegaze",
    name: { ru: "Шугейз", en: "Shoegaze" },
    about: {
      ru: "Фузз тонет в реверберации",
      en: "Fuzz drowned in reverb",
    },
    group: "ambient",
    match: [{ artist: "My Bloody Valentine" }, { artist: "Slowdive" }],
    chain: [
      driveGate,
      fx("fuzz", { voice: "muff", drive: 6, tone: 5 }),
      fx("amp", { voice: "jazz", gain: 3, bass: 5, middle: 6, treble: 5 }),
      fx("cabinet", { cab: "jazz-2x12", highCut: 7000 }),
      fx("chorus", { rate: 0.35, depth: 80, mix: 50 }),
      fx("delay", { time: 450, feedback: 40, mix: 22, spread: 80, tone: 3500 }),
      fx("reverb", { space: "hall", decay: 5.5, mix: 48, tone: 4000 }),
    ],
    level: 0,
  }),
  preset({
    id: "ambient",
    name: { ru: "Эмбиент", en: "Ambient" },
    about: {
      ru: "Чистый звук, который долго тает",
      en: "Clean notes that take long to melt",
    },
    group: "ambient",
    match: [{ artist: "Sigur Rós" }, { artist: "Explosions in the Sky" }],
    chain: [
      fx("compressor", { threshold: -32, ratio: 4, gain: 6 }),
      fx("amp", { voice: "chime", gain: 2.6, bass: 4, middle: 5, treble: 5 }),
      fx("cabinet", { cab: "chime-2x12" }),
      fx("chorus", { rate: 0.3, depth: 40, mix: 35 }),
      fx("delay", { sync: "1/8d", feedback: 48, mix: 32, spread: 100 }),
      fx("reverb", { space: "hall", decay: 6, mix: 46, preDelay: 30 }),
    ],
    level: 3.5,
  }),
  preset({
    id: "phaser",
    name: { ru: "Фазер", en: "Phaser" },
    about: {
      ru: "Медленное вращение на лёгком перегрузе",
      en: "Slow swirl over a light crunch",
    },
    group: "drive",
    chain: [
      driveGate,
      fx("phaser", { stages: "4", rate: 0.35, depth: 75, feedback: 15 }),
      fx("amp", { voice: "british", gain: 4.5, middle: 6 }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("reverb", { space: "plate", decay: 1.5, mix: 14 }),
    ],
    level: -5,
  }),
  preset({
    id: "acoustic",
    name: { ru: "Акустика из электро", en: "Acoustic simulator" },
    about: {
      ru: "Убирает звукосниматель, добавляет корпус",
      en: "Takes the pickup out and puts a body in",
    },
    group: "acoustic",
    chain: [
      fx("compressor", { threshold: -28, ratio: 2.5, attack: 15, gain: 3 }),
      fx("cabinet", {
        cab: "acoustic-body",
        lowCut: 70,
        highCut: 16000,
        mic: 60,
      }),
      fx("eq", { lowMidHz: 250, lowMid: -2, high: 3 }),
      fx("reverb", { space: "room", decay: 0.8, mix: 16 }),
    ],
    level: 8,
  }),
  preset({
    id: "bass-clean",
    name: { ru: "Чистый бас", en: "Clean bass" },
    about: { ru: "Ровный и глубокий", en: "Even and deep" },
    group: "bass",
    instrument: "bass",
    match: [{ artist: "Red Hot Chili Peppers", part: "bass" }],
    chain: [
      fx("compressor", { threshold: -24, ratio: 4, attack: 15, gain: 4 }),
      fx("amp", { voice: "bass", gain: 3, bass: 6, middle: 5, treble: 5 }),
      fx("cabinet", { cab: "bass-8x10", lowCut: 30 }),
    ],
    level: 0,
  }),
  preset({
    id: "bass-vintage",
    name: { ru: "Винтажный бас", en: "Vintage bass" },
    about: {
      ru: "Мягкие верха, как на старых пластинках",
      en: "Soft top, like on old records",
    },
    group: "bass",
    instrument: "bass",
    match: [
      { artist: "The Beatles", part: "bass" },
      { artist: "Машина времени", part: "bass" },
    ],
    chain: [
      fx("compressor", { threshold: -26, ratio: 3, attack: 25, gain: 3 }),
      fx("amp", { voice: "bass", gain: 4, bass: 6, middle: 6, treble: 3 }),
      fx("cabinet", { cab: "bass-1x15", lowCut: 30, mic: 30 }),
    ],
    level: -3,
  }),
  preset({
    id: "bass-drive",
    name: { ru: "Перегруженный бас", en: "Driven bass" },
    about: {
      ru: "Рычит медиатор, низ остаётся",
      en: "Pick growl with the lows kept",
    },
    group: "bass",
    instrument: "bass",
    match: [
      { artist: "Metallica", part: "bass" },
      { artist: "Nirvana", part: "bass" },
      { artist: "Lumen", part: "bass" },
      { artist: "Король и Шут", part: "bass" },
      { artist: "Rammstein", part: "bass" },
    ],
    chain: [
      fx("gate", { threshold: -44 }),
      fx("compressor", { threshold: -26, ratio: 4, attack: 10, gain: 4 }),
      fx("overdrive", { voice: "screamer", drive: 5, tone: 6, level: 2 }),
      fx("amp", { voice: "bass", gain: 6, bass: 6.5, middle: 6, treble: 6 }),
      fx("cabinet", { cab: "bass-8x10", lowCut: 35, highCut: 7000 }),
    ],
    level: -8.5,
  }),
];

/**
 * In the spirit of well-known records. Where the gear is documented the knobs start from it
 * (README.md lists the sources); where it is not, the line says "by ear".
 */
const SONGS: RigPreset[] = [
  preset({
    id: "kino-gruppa-krovi-lead",
    name: {
      ru: "Кино — «Группа крови», соло",
      en: "Kino — Gruppa krovi, lead",
    },
    about: {
      ru: "Компрессор, цифровое эхо и стереохорус прямо в пульт",
      en: "Compressor, digital echo and stereo chorus straight into the desk",
    },
    group: "song",
    match: [
      { artist: "Кино", song: "Группа крови", part: "lead" },
      { artist: "Кино", part: "lead" },
    ],
    chain: [
      quietGate,
      fx("compressor", {
        threshold: -34,
        ratio: 6,
        attack: 6,
        release: 220,
        gain: 8,
      }),
      fx("overdrive", { voice: "blues", drive: 4.5, tone: 5.5, level: 0 }),
      fx("amp", { voice: "jazz", gain: 3.5, bass: 4, middle: 6, treble: 6 }),
      fx("cabinet", { cab: "jazz-2x12", highCut: 8000 }),
      fx("chorus", { rate: 0.8, depth: 50, mix: 50 }),
      fx("delay", { sync: "1/4", feedback: 28, mix: 24, tone: 7000 }),
      fx("reverb", { space: "plate", decay: 2, mix: 16 }),
    ],
    level: 0,
  }),
  preset({
    id: "kino-gruppa-krovi-rhythm",
    name: {
      ru: "Кино — «Группа крови», ритм",
      en: "Kino — Gruppa krovi, rhythm",
    },
    about: {
      ru: "Чистый ритм с хорусом, упругий и холодный",
      en: "Clean chorused rhythm, springy and cold",
    },
    group: "song",
    match: [{ artist: "Кино", song: "Группа крови", part: "rhythm" }],
    chain: [
      fx("compressor", { threshold: -30, ratio: 4, attack: 10, gain: 5 }),
      fx("amp", { voice: "jazz", gain: 4, bass: 4, middle: 5, treble: 7 }),
      fx("cabinet", { cab: "jazz-2x12", mic: 60 }),
      fx("eq", { lowCut: 100, lowMid: -2 }),
      fx("chorus", { rate: 0.9, depth: 60, mix: 55 }),
      fx("reverb", { space: "plate", decay: 1.6, mix: 14 }),
    ],
    level: 8,
  }),
  preset({
    id: "kino-bass",
    name: { ru: "Кино — бас", en: "Kino — bass" },
    about: {
      ru: "Медиатор и лёгкий хорус, на слух",
      en: "Pick and a light chorus, by ear",
    },
    group: "song",
    instrument: "bass",
    match: [
      { artist: "Кино", song: "Группа крови", part: "bass" },
      { artist: "Кино", part: "bass" },
      { artist: "The Cure", part: "bass" },
      { artist: "Joy Division", part: "bass" },
      { artist: "Молчат Дома", part: "bass" },
    ],
    chain: [
      fx("compressor", { threshold: -28, ratio: 5, attack: 12, gain: 5 }),
      fx("amp", { voice: "bass", gain: 2.5, bass: 5, middle: 6, treble: 7 }),
      fx("cabinet", { cab: "direct", lowCut: 35, highCut: 7000 }),
      fx("chorus", { rate: 0.6, depth: 35, mix: 32 }),
      fx("reverb", { space: "plate", decay: 1.2, mix: 6 }),
    ],
    level: 4.5,
  }),
  preset({
    id: "kino",
    name: { ru: "Кино — гитара", en: "Kino — guitar" },
    about: {
      ru: "Хорус и эхо на любую песню группы",
      en: "Chorus and echo for any of their songs",
    },
    group: "song",
    match: [{ artist: "Кино" }, { artist: "Кино", part: "rhythm" }],
    chain: [
      fx("compressor", { threshold: -30, ratio: 4, gain: 5 }),
      off("overdrive", { voice: "blues", drive: 5 }),
      fx("amp", { voice: "jazz", gain: 4, bass: 4, middle: 5, treble: 6 }),
      fx("cabinet", { cab: "jazz-2x12" }),
      fx("chorus", { rate: 0.8, depth: 50, mix: 50 }),
      fx("delay", { sync: "1/8", feedback: 20, mix: 14, tone: 7000 }),
      fx("reverb", { space: "plate", decay: 1.6, mix: 12 }),
    ],
    level: 7,
  }),
  preset({
    id: "lumen-goret",
    name: { ru: "Lumen — «Гореть»", en: "Lumen — Goret'" },
    about: {
      ru: "Плотный альтернативный ритм, на слух",
      en: "Dense alternative rhythm, by ear",
    },
    group: "song",
    match: [{ artist: "Lumen", song: "Гореть" }, { artist: "Lumen" }],
    chain: [
      tightGate,
      fx("amp", {
        voice: "highgain",
        gain: 4.5,
        bass: 5,
        middle: 5.5,
        treble: 6,
        presence: 5,
      }),
      fx("cabinet", { cab: "modern-4x12", lowCut: 75, highCut: 9000 }),
      fx("delay", { sync: "1/8", feedback: 15, mix: 7, spread: 60 }),
      fx("reverb", { space: "plate", decay: 1.3, mix: 10 }),
    ],
    level: -9,
  }),
  preset({
    id: "lumen-goret-lead",
    name: {
      ru: "Lumen — «Гореть», проигрыш",
      en: "Lumen — Goret', lead",
    },
    about: {
      ru: "Перегруз с эхом в темп для проигрыша, на слух",
      en: "Drive with an echo in time for the hook, by ear",
    },
    group: "song",
    match: [
      { artist: "Lumen", song: "Гореть", part: "lead" },
      { artist: "Lumen", part: "lead" },
    ],
    chain: [
      driveGate,
      fx("overdrive", { voice: "screamer", drive: 3, tone: 6, level: 5 }),
      fx("amp", { voice: "british", gain: 5.5, bass: 4, middle: 7, treble: 6 }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("delay", { sync: "1/8d", feedback: 32, mix: 24, spread: 60 }),
      fx("reverb", { space: "hall", decay: 2.2, mix: 18 }),
    ],
    level: -9.5,
  }),
  preset({
    id: "splin",
    name: { ru: "Сплин — гитара", en: "Splean — guitar" },
    about: {
      ru: "Британский усилитель на грани и пластина",
      en: "A British amp on the edge with a plate",
    },
    group: "song",
    match: [{ artist: "Сплин" }],
    chain: [
      driveGate,
      fx("amp", { voice: "british", gain: 3.4, bass: 5, middle: 6, treble: 6 }),
      fx("cabinet", { cab: "british-4x12", mic: 55 }),
      fx("delay", { sync: "1/4", feedback: 18, mix: 10 }),
      fx("reverb", { space: "plate", decay: 1.8, mix: 16 }),
    ],
    level: -3,
  }),
  preset({
    id: "bi-2",
    name: { ru: "Би-2 — соло", en: "Bi-2 — lead" },
    about: {
      ru: "Просторное соло с длинным эхом, на слух",
      en: "Spacious lead with a long echo, by ear",
    },
    group: "song",
    match: [{ artist: "Би-2", part: "lead" }],
    chain: [
      driveGate,
      fx("overdrive", { voice: "blues", drive: 5, tone: 5, level: 3 }),
      fx("amp", { voice: "chime", gain: 4.5, bass: 4, middle: 6, treble: 6 }),
      fx("cabinet", { cab: "chime-2x12" }),
      fx("delay", { sync: "1/4", feedback: 35, mix: 24, spread: 40 }),
      fx("reverb", { space: "hall", decay: 2.6, mix: 20 }),
    ],
    level: -7.5,
  }),
  preset({
    id: "zemfira",
    name: { ru: "Земфира — гитара", en: "Zemfira — guitar" },
    about: {
      ru: "Прозрачный кранч с лёгким хорусом, на слух",
      en: "Transparent crunch with a light chorus, by ear",
    },
    group: "song",
    match: [{ artist: "Земфира" }, { artist: "Мумий Тролль" }],
    chain: [
      quietGate,
      fx("compressor", { threshold: -26, ratio: 3, gain: 3 }),
      fx("amp", { voice: "chime", gain: 4.4, bass: 5, middle: 6, treble: 5 }),
      fx("cabinet", { cab: "chime-2x12" }),
      fx("chorus", { rate: 0.5, depth: 30, mix: 30 }),
      fx("reverb", { space: "plate", decay: 1.8, mix: 16 }),
    ],
    level: -1,
  }),
  preset({
    id: "nirvana-teen-spirit",
    name: {
      ru: "Nirvana — Smells Like Teen Spirit",
      en: "Nirvana — Smells Like Teen Spirit",
    },
    about: {
      ru: "Оранжевый дисторшн; для куплета выключи его и включи хорус",
      en: "Orange distortion; for the verse switch it off and the chorus on",
    },
    group: "song",
    match: [
      { artist: "Nirvana", song: "Smells Like Teen Spirit" },
      { artist: "Nirvana" },
    ],
    chain: [
      driveGate,
      fx("distortion", { voice: "orange", drive: 7, tone: 4, level: 4 }),
      fx("amp", {
        voice: "american",
        gain: 4.5,
        bass: 6,
        middle: 7,
        treble: 6,
      }),
      fx("cabinet", { cab: "modern-4x12", mic: 55 }),
      off("chorus", { rate: 1.1, depth: 85, mix: 50 }),
      fx("reverb", { space: "room", decay: 0.8, mix: 9 }),
    ],
    level: -10,
  }),
  preset({
    id: "nirvana-come-as-you-are",
    name: { ru: "Nirvana — Come As You Are", en: "Nirvana — Come As You Are" },
    about: {
      ru: "Водянистый хорус; дисторшн ждёт припева",
      en: "Watery chorus; the distortion waits for the chorus",
    },
    group: "song",
    match: [{ artist: "Nirvana", song: "Come As You Are" }],
    chain: [
      quietGate,
      off("distortion", { voice: "orange", drive: 7, tone: 4, level: 0 }),
      fx("amp", { voice: "american", gain: 3, bass: 6, middle: 7, treble: 6 }),
      fx("cabinet", { cab: "american-2x12" }),
      fx("chorus", { rate: 0.95, depth: 90, mix: 50 }),
      fx("reverb", { space: "room", decay: 0.8, mix: 10 }),
    ],
    level: 6.5,
  }),
  preset({
    id: "metallica-rhythm",
    name: { ru: "Metallica — ритм", en: "Metallica — rhythm" },
    about: {
      ru: "Вырезанная середина и быстрый гейт",
      en: "Scooped middle and a fast gate",
    },
    group: "song",
    match: [
      { artist: "Metallica", song: "Master of Puppets" },
      { artist: "Metallica", song: "Enter Sandman" },
      { artist: "Metallica" },
    ],
    chain: [
      tightGate,
      fx("amp", {
        voice: "highgain",
        gain: 6,
        bass: 3.5,
        middle: 2,
        treble: 7,
        presence: 6,
      }),
      fx("eq", { low: 2, lowMidHz: 750, lowMid: -7, high: 2 }),
      fx("cabinet", { cab: "modern-4x12", lowCut: 70, highCut: 9500 }),
    ],
    level: -9.5,
  }),
  preset({
    id: "metallica-lead",
    name: { ru: "Metallica — соло", en: "Metallica — lead" },
    about: {
      ru: "Педаль в середине хода даёт тот самый выкрик",
      en: "A half-open wah gives that shout",
    },
    group: "song",
    match: [{ artist: "Metallica", part: "lead" }],
    chain: [
      tightGate,
      fx("wah", { mode: "pedal", position: 62, resonance: 4, mix: 55 }),
      fx("overdrive", { voice: "screamer", drive: 2, tone: 6, level: 4 }),
      fx("amp", { voice: "highgain", gain: 6, bass: 5, middle: 5, treble: 6 }),
      fx("cabinet", { cab: "modern-4x12", highCut: 9000 }),
      fx("delay", { time: 380, feedback: 25, mix: 14 }),
      fx("reverb", { space: "hall", decay: 1.8, mix: 12 }),
    ],
    level: -11.5,
  }),
  preset({
    id: "metallica-clean",
    name: { ru: "Metallica — чистый", en: "Metallica — clean" },
    about: {
      ru: "Перебор из баллад: транзисторный усилитель с хорусом",
      en: "Ballad picking: a solid-state amp with chorus",
    },
    group: "song",
    match: [
      { artist: "Metallica", song: "Nothing Else Matters" },
      { artist: "Metallica", song: "One" },
    ],
    chain: [
      fx("compressor", { threshold: -28, ratio: 3, gain: 4 }),
      fx("amp", { voice: "jazz", gain: 4, bass: 5, middle: 4, treble: 6 }),
      fx("cabinet", { cab: "jazz-2x12" }),
      fx("chorus", { rate: 0.6, depth: 40, mix: 42 }),
      fx("reverb", { space: "hall", decay: 2.4, mix: 20 }),
    ],
    level: 6,
  }),
  preset({
    id: "pink-floyd-comfortably-numb",
    name: {
      ru: "Pink Floyd — Comfortably Numb, соло",
      en: "Pink Floyd — Comfortably Numb, lead",
    },
    about: {
      ru: "Компрессор, фузз в чистый усилитель и эхо 480 мс",
      en: "Compressor, fuzz into a clean amp and a 480 ms echo",
    },
    group: "song",
    match: [
      { artist: "Pink Floyd", song: "Comfortably Numb", part: "lead" },
      { artist: "Pink Floyd", part: "lead" },
      { artist: "David Gilmour" },
    ],
    chain: [
      driveGate,
      fx("compressor", { threshold: -28, ratio: 4, attack: 10, gain: 5 }),
      fx("fuzz", { voice: "muff", drive: 6, tone: 4, level: -2 }),
      fx("amp", { voice: "british", gain: 2, bass: 6, middle: 5, treble: 5 }),
      fx("cabinet", { cab: "british-4x12", mic: 45 }),
      fx("chorus", { rate: 0.9, depth: 18, mix: 22 }),
      fx("delay", { time: 480, feedback: 42, mix: 22, tone: 4500 }),
      fx("reverb", { space: "hall", decay: 3, mix: 22 }),
    ],
    level: -1.5,
  }),
  preset({
    id: "pink-floyd-clean",
    name: { ru: "Pink Floyd — чистый", en: "Pink Floyd — clean" },
    about: {
      ru: "Сжатый прозрачный звук с эхом",
      en: "Squeezed transparent sound with an echo",
    },
    group: "song",
    match: [
      { artist: "Pink Floyd", song: "Shine On You Crazy Diamond" },
      { artist: "Pink Floyd", song: "Wish You Were Here", part: "lead" },
      { artist: "Pink Floyd" },
    ],
    chain: [
      fx("compressor", {
        threshold: -32,
        ratio: 5,
        attack: 12,
        release: 260,
        gain: 7,
      }),
      fx("amp", {
        voice: "american",
        gain: 3.8,
        bass: 5,
        middle: 6,
        treble: 6,
      }),
      fx("cabinet", { cab: "american-2x12" }),
      fx("delay", { time: 440, feedback: 30, mix: 16, tone: 4500 }),
      fx("reverb", { space: "hall", decay: 3, mix: 24 }),
    ],
    level: 4.5,
  }),
  preset({
    id: "rhcp-under-the-bridge",
    name: {
      ru: "Red Hot Chili Peppers — Under the Bridge",
      en: "Red Hot Chili Peppers — Under the Bridge",
    },
    about: {
      ru: "Почти чистый британец с открытым верхом",
      en: "An almost clean British amp with an open top",
    },
    group: "song",
    match: [
      { artist: "Red Hot Chili Peppers", song: "Under the Bridge" },
      { artist: "Red Hot Chili Peppers", song: "Californication" },
      { artist: "Red Hot Chili Peppers" },
    ],
    chain: [
      fx("compressor", { threshold: -26, ratio: 3, attack: 15, gain: 3 }),
      fx("amp", {
        voice: "british",
        gain: 1.6,
        bass: 5,
        middle: 7,
        treble: 7,
        presence: 8,
      }),
      fx("cabinet", { cab: "british-4x12", mic: 60 }),
      fx("reverb", { space: "room", decay: 0.7, mix: 12 }),
    ],
    level: 4.5,
  }),
  preset({
    id: "rhcp-lead",
    name: {
      ru: "Red Hot Chili Peppers — соло",
      en: "Red Hot Chili Peppers — lead",
    },
    about: {
      ru: "Дисторшн поверх чистого усилителя, без эха",
      en: "Distortion over a clean amp, no echo",
    },
    group: "song",
    match: [{ artist: "Red Hot Chili Peppers", part: "lead" }],
    chain: [
      driveGate,
      fx("distortion", { voice: "orange", drive: 5, tone: 5, level: 3 }),
      fx("amp", { voice: "british", gain: 2.6, bass: 4, middle: 7, treble: 6 }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("reverb", { space: "room", decay: 0.8, mix: 12 }),
    ],
    level: -6,
  }),
  preset({
    id: "acdc-rhythm",
    name: { ru: "AC/DC — ритм", en: "AC/DC — rhythm" },
    about: {
      ru: "Мало усиления, много громкости",
      en: "Little gain, a lot of volume",
    },
    group: "song",
    match: [{ artist: "AC/DC" }],
    chain: [
      driveGate,
      fx("amp", {
        voice: "british",
        gain: 3.8,
        bass: 3,
        middle: 6,
        treble: 6,
        presence: 4,
        master: 7,
      }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("reverb", { space: "room", decay: 0.6, mix: 9 }),
    ],
    level: -6,
  }),
  preset({
    id: "acdc-lead",
    name: { ru: "AC/DC — соло", en: "AC/DC — lead" },
    about: {
      ru: "Тот же стек, раскрученный дальше",
      en: "The same stack turned further",
    },
    group: "song",
    match: [{ artist: "AC/DC", part: "lead" }],
    chain: [
      driveGate,
      fx("compressor", { threshold: -24, ratio: 2, attack: 5, gain: 5 }),
      fx("amp", {
        voice: "british",
        gain: 5,
        bass: 5,
        middle: 6,
        treble: 5,
        presence: 4,
        master: 7,
      }),
      fx("cabinet", { cab: "british-4x12" }),
      fx("reverb", { space: "room", decay: 0.8, mix: 12 }),
    ],
    level: -8.5,
  }),
  preset({
    id: "u2-streets",
    name: {
      ru: "U2 — Where the Streets Have No Name",
      en: "U2 — Where the Streets Have No Name",
    },
    about: {
      ru: "Эхо на восьмую с точкой достраивает рисунок, темп 126",
      en: "A dotted-eighth echo completes the pattern, tempo 126",
    },
    group: "song",
    match: [
      { artist: "U2", song: "Where the Streets Have No Name" },
      { artist: "U2" },
      { artist: "Coldplay", part: "lead" },
    ],
    tempo: 126,
    chain: [
      fx("compressor", { threshold: -28, ratio: 3, gain: 4 }),
      fx("amp", { voice: "chime", gain: 3.6, bass: 4, middle: 5, treble: 7 }),
      fx("cabinet", { cab: "chime-2x12", mic: 60 }),
      fx("delay", { sync: "1/8d", feedback: 30, mix: 38, tone: 6500 }),
      fx("reverb", { space: "hall", decay: 2.4, mix: 18 }),
    ],
    level: -1.5,
  }),
  preset({
    id: "police",
    name: { ru: "The Police — гитара", en: "The Police — guitar" },
    about: {
      ru: "Компрессор и флэнжер, настроенный как хорус",
      en: "Compressor and a flanger set like a chorus",
    },
    group: "song",
    match: [
      { artist: "The Police", song: "Message in a Bottle" },
      { artist: "The Police", song: "Every Breath You Take" },
      { artist: "The Police" },
    ],
    chain: [
      fx("compressor", { threshold: -32, ratio: 6, attack: 8, gain: 7 }),
      fx("amp", { voice: "american", gain: 4, bass: 4, middle: 5, treble: 7 }),
      fx("cabinet", { cab: "american-2x12", mic: 60 }),
      fx("flanger", { rate: 0.35, depth: 35, delay: 3, feedback: 15, mix: 45 }),
      fx("delay", { time: 330, feedback: 20, mix: 12 }),
      fx("reverb", { space: "plate", decay: 1.4, mix: 12 }),
    ],
    level: 6,
  }),
];

export const RIG_PRESETS: readonly RigPreset[] = [...GENERIC, ...SONGS];

export function rigPreset(id: string): RigPreset | undefined {
  return RIG_PRESETS.find((preset) => preset.id === id);
}

/** What a preset is for, judging by the first song it is matched with. */
export function partOfPreset({ id, instrument, match }: RigPreset): PresetPart {
  if (instrument === "bass") return "bass";
  return match[0]?.part === "lead" || id.endsWith("-lead") ? "lead" : "rhythm";
}
