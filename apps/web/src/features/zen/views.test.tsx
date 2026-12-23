/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { parse, type Rhythm, withCapo } from "@chordtune/chord-sheet";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";

import { songSound } from "@/features/rhythm/playback";

import en from "../../../messages/en.json";
import ru from "../../../messages/ru.json";
import { type PlayerView, prepareScore, scoreAt } from "./breakdown";
import { BreakdownView } from "./breakdown-view";
import { ChordsView } from "./chords-view";
import { nextSpeed, PlayerControls } from "./player-controls";
import { ZenMode } from "./zen-mode";

const doc = (source: string) => parse(source).doc;
const sound = songSound({ capo: null });
const pick: Rhythm = {
  key: "A",
  name: "Перебор",
  kind: "pick",
  time: "4/4",
  steps: (["B", 3, 2, 3, 1, 3, 2, 3] as const).map((ref) => ({
    strings: [ref],
  })),
};
const strum: Rhythm = {
  key: "B",
  name: "Бой",
  kind: "strum",
  time: "4/4",
  steps: [{ stroke: "D" }, null, { stroke: "D" }, { stroke: "U" }],
};
const tab = (source: string) =>
  `{start_of_alphatex}\n${source}\n{end_of_alphatex}`;

function render(node: React.ReactNode, locale: "ru" | "en" = "ru") {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "ru" ? ru : en}
      timeZone="UTC"
    >
      {node}
    </NextIntlClientProvider>,
  );
}

/** The words on screen, tags aside. */
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function breakdown(
  source: string,
  time: number,
  { locale = "ru", repeat = false, capo = 0 } = {} as {
    locale?: "ru" | "en";
    repeat?: boolean;
    capo?: number;
  },
) {
  const view = withCapo(doc(source), sound.tuning.strings, 0, capo).doc;
  const score = prepareScore(view, [pick, strum], 60, songSound({ capo }));
  return render(
    <BreakdownView
      score={score}
      position={scoreAt(score, time, repeat)}
      repeat={repeat}
      title="Интро"
      barLabel="1/2"
      pattern="Перебор"
      warning={null}
      partName={(section) => view.sections[section]?.label ?? `#${section}`}
      onSeek={() => {}}
    />,
    locale,
  );
}

const INTRO = "[Интро] @A\n|${Am}|${C}|\n\n[Куплет] @B\n${G}la";

describe("BreakdownView", () => {
  test("every column is a named button and one is current", () => {
    const html = breakdown(INTRO, 1);
    expect(html).toContain('aria-label="1, 5-я струна Открытая"');
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="3, 2-я струна 1-й лад" aria-current/);
    expect(breakdown(INTRO, 1, { locale: "en" })).toContain(
      'aria-label="1, String 5 Open"',
    );
  });

  test("the next bars fill the page instead of a now/next pair", () => {
    const html = breakdown(INTRO, 1);
    const text = words(html);
    expect(html.match(/<button/g)?.length).toBeGreaterThanOrEqual(16);
    expect(text).not.toContain("Сейчас");
    expect(text).toContain("Am");
    expect(text).toContain("C");
  });

  test("before strumming, its section, chords and words are announced", () => {
    expect(words(breakdown(INTRO, 7.5))).toContain("Дальше · Куплет G la");
    // Repeating the part goes back to its beginning instead.
    const again = words(breakdown(INTRO, 7.5, { repeat: true }));
    expect(again).not.toContain("Куплет");
    expect(again).toContain("Am");
  });

  test("picked words are under their notes", () => {
    const text = words(breakdown("[Куплет] @A\n${Am}Зачем крич${C}ать", 0));
    expect(text).toContain("Зачем крич-");
    expect(text).toContain("ать");
  });

  test("hold, rest, muted and the end of the song", () => {
    const html = breakdown(tab("(0.6 2.5) -.6 r x.3"), 0);
    expect(html).toContain("6-я струна Открытая, 5-я струна 2-й лад");
    expect(html).toContain("Держать");
    expect(html).toContain('aria-label="3, Пауза"');
    expect(html).toContain("3-я струна Глушение");
    expect(words(html)).toContain("Финал");
  });

  test("an unreachable note says so instead of a fret", () => {
    const html = breakdown(tab("0.6 5.1 7.1 8.1"), 0, { capo: 5 });
    expect(html).toContain("Не сыграть");
    expect(words(html)).toContain("?");
  });
});

describe("ChordsView", () => {
  const view = doc(INTRO + "\nбез аккордов\n${Am}дальше");
  const score = prepareScore(view, [pick, strum], 60, sound);
  const at = (time: number) =>
    render(
      <ChordsView
        doc={view}
        position={scoreAt(score, time, false)}
        repeat={false}
        tempo="60 BPM"
        partName={(section) => view.sections[section]?.label ?? ""}
        onSeekLine={() => {}}
      />,
    );

  test("the chord now and next, the pattern's step, the words", () => {
    const html = at(10);
    const text = words(html);
    expect(text).toContain("Сейчас G");
    expect(text).toContain("Дальше Am");
    expect(text).toContain("Бой 60 BPM 1 ↓ 2 · 3 ↓ 4 ↑");
    expect(text).toContain("без аккордов");
    expect(text).toContain("дальше");
    expect(html.match(/data-active="true"/g)).toHaveLength(1);
  });

  test("the last chord is followed by the end", () => {
    expect(words(at(13))).toContain("Финал");
  });
});

describe("PlayerControls", () => {
  const view = doc(INTRO);
  const score = prepareScore(view, [pick, strum], 60, sound);
  const at = (time: number, speed = 1) =>
    render(
      <PlayerControls
        score={score}
        position={scoreAt(score, time, false)}
        time={time}
        partName={(section) => view.sections[section]?.label ?? ""}
        playing={false}
        ready={false}
        speed={speed}
        onSpeedChange={() => {}}
        repeat={false}
        onRepeatChange={() => {}}
        muted={false}
        onMutedChange={() => {}}
        onToggle={() => {}}
        onSeek={() => {}}
      />,
    );

  test("the place in the song, in listening time", () => {
    expect(words(at(5))).toContain("0:05 Интро · Такт 2 из 2 0:12");
    expect(words(at(5, 0.5))).toContain("0:10 Интро · Такт 2 из 2 0:24");
    expect(at(5)).toContain('aria-valuetext="Интро, такт 2 из 2"');
  });

  test("the last bar has no next one", () => {
    expect(at(9)).toMatch(/aria-label="Следующий такт"[^>]*disabled=""/);
    expect(at(5)).not.toMatch(/aria-label="Следующий такт"[^>]*disabled=""/);
  });

  test("speed goes round every step, slower first", () => {
    const seen = [1];
    while (seen.length < 6) {
      seen.push(nextSpeed(seen.at(-1)!));
    }
    expect(seen).toEqual([1, 0.75, 0.5, 1.5, 1.25, 1]);
  });
});

describe("ZenMode opens on", () => {
  const open = (source: string, initialView?: PlayerView) =>
    render(
      <ZenMode
        initialView={initialView}
        doc={doc(source)}
        rhythms={[pick, strum]}
        bpm={92}
        speed={0.75}
        onSpeedChange={() => {}}
        mode="inline"
        onModeChange={() => {}}
        sound={sound}
        title="До рассвета"
        artist="Север"
        songKey="Am"
        played={0}
        onFinished={() => {}}
        onClose={() => {}}
      />,
    );

  test("the breakdown from the first note when the song has notes", () => {
    const html = open(INTRO);
    expect(html).toMatch(/aria-pressed="true"[^>]*>(<svg.*?<\/svg>)?Разбор/);
    const text = words(html);
    expect(text).toContain("Север · Am · 4/4");
    expect(text).toContain("Интро Такт 1 из 2 Перебор · 69 BPM");
    expect(html).toMatch(/aria-label="1, 5-я струна Открытая" aria-current/);
  });

  test("the view it was asked for", () => {
    const pressed = (label: string) =>
      new RegExp(`aria-pressed="true"[^>]*>(<svg.*?</svg>)?${label}`);
    expect(open(INTRO, "chords")).toMatch(pressed("Аккорды"));
    expect(open(INTRO, "text")).toMatch(pressed("Весь текст"));
    expect(open(INTRO, "breakdown")).toMatch(pressed("Разбор"));
  });

  test("the whole text, as before, when it has only strumming", () => {
    const html = open("[Куплет] @B\n${Am}слова ${C}песни");
    expect(html).not.toContain("Разбор");
    expect(html).toMatch(
      /aria-pressed="true"[^>]*>(<svg.*?<\/svg>)?Весь текст/,
    );
    expect(words(html)).toContain("Над словами Полоса Сначала");
  });

  test("the whole text when the tab is plain ASCII, without a cursor", () => {
    const html = open(
      "[Соло]\n{start_of_tab}\ne|--0--|\n{end_of_tab}\n\n[Куплет] @B\n${Am}ля",
    );
    expect(html).not.toContain("Разбор");
    expect(html).toContain("e|--0--|");
  });
});

test("both languages have the same player strings", () => {
  expect(Object.keys(en.zen).sort()).toEqual(Object.keys(ru.zen).sort());
});
