import {
  type PresetGroup,
  RIG_PRESETS,
  type RigPreset,
  soundKey,
} from "@chordtune/audio";

/** Order of the tags over the list. */
export const PRESET_GROUPS = [
  "song",
  "clean",
  "drive",
  "heavy",
  "ambient",
  "acoustic",
  "bass",
] as const satisfies readonly PresetGroup[];

const keys = new Map(
  RIG_PRESETS.map((preset) => [
    preset.id,
    soundKey(
      [
        preset.name.ru,
        preset.name.en,
        preset.about.ru,
        preset.about.en,
        ...preset.match.flatMap(({ artist, song }) => [artist, song ?? ""]),
      ].join(" "),
    ),
  ]),
);

/** Every word has to be there, in either alphabet: «метал», "metallika", «крови кино». */
const matches = (key: string, query: string) =>
  soundKey(query)
    .split(" ")
    .every((word) => key.includes(word));

export function searchPresets(
  query: string,
  group: PresetGroup | null,
): RigPreset[] {
  return RIG_PRESETS.filter(
    (preset) =>
      (!group || preset.group === group) &&
      (!query.trim() || matches(keys.get(preset.id)!, query)),
  );
}

export const nameMatches = (name: string, query: string) =>
  !query.trim() || matches(soundKey(name), query);

/** The dry phrase that shows a preset best. */
export function phraseFor(preset: RigPreset | undefined) {
  if (preset?.instrument === "bass") return "bass" as const;
  if (preset?.id.endsWith("-lead") || preset?.match[0]?.part === "lead") {
    return "lead" as const;
  }
  return preset?.group === "heavy" ? ("riff" as const) : ("strums" as const);
}
