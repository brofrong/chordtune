# Песня целиком: партии, разбор трека, новый плеер, процессор

Ночная работа 23–24.12.2026. Владелец спит до 07:00, решения принимаются без него и записываются здесь.

## Чего хочет владелец

- Открыл песню и сразу играешь: текст, аккорды и табы вместе, без перегруженности. **Перегруженность нынешнего плеера бесит больше всего.**
- Партии всех инструментов, как в Songsterr; аккорды, как в «Хорде».
- Дал файл или ссылку на YouTube, получил черновик: партии, аккорды, текст. Разборы видят все.
- Сложную песню можно играть просто боем.
- Приложение слушает гитару и двигает песню за игроком.
- Гитарный процессор: пресеты под песню, своя страница, эффекты на партии при воспроизведении.
- Удобный редактор: мышкой и текстом. Удобный поиск, топы, офлайн на телефоне, классный тюнер.

## Модель

- `arrangement.content` остаётся главным: текст с аккордами задаёт такты (`timeline`).
- `arrangement.parts: SongPart[]` (`packages/chord-sheet/src/part.ts`): партии на alphaTex. **Такт N партии звучит с тактом N песни.** Лады `3.2.8`, ноты `c#4.8`, барабаны `bd.8`, `(sn hh).8`.
- `arrangement.recording`: начало каждого такта в секундах в оригинале, `youtubeId` и `transcriptionId`.
- `transcription`: задание разбора. Звук и стемы живут у сервиса `apps/transcriber`, слышит их только тот, кто загрузил (авторское право). Остальные слушают оригинал через встроенный плеер YouTube, привязанный по `barStarts`.
- Всё новое необязательно: старые песни и старые приложения работают как раньше.

## Экран песни

Страница песни и есть плеер. Отдельного полноэкранного режима с другим видом нет.

```
←  Creep · Radiohead                                   ♡   ⤓   ⋯
Куплет 1
 G                       B
 When you were here before, couldn't look you in the eyes
 ──0─────0───  (табы выбранной партии, под теми же словами, если включены)
 …
┌───────────────────────────────────────────────────────────────┐
│ Гитара ▾   Текст|Табы|Гриф     ▶  ──●──────── 2:05    🎤   1×  ⋯ │
└───────────────────────────────────────────────────────────────┘
```

Правила:

- Первая строка песни видна сразу при открытии на телефоне 390×844 и на ноутбуке.
- На экране одновременно не больше семи элементов управления, считая шапку песни. Всё остальное в «⋯».
- Одна нижняя панель. Во время игры шапка сайта и меню уходят, остаются песня и панель.
- Такт выделяется мягкой подложкой, по ней идёт указатель. Тап по такту переносит туда.
- Строка песни разложена по тактам: аккорды, слова и табы одного такта в одной колонке. Ширину такта задаёт самое широкое из трёх, длинная строка переносится по тактам.
- Схемы аккордов по тапу на аккорд; полоса схем сворачивается и по умолчанию свёрнута на телефоне.
- «Проще»: песня боем, без сложных аккордов, с удобным каподастром.
- «Слушать меня»: микрофон ведёт песню. Видно, что приложение услышало.
- Никаких пояснительных абзацев и украшений. Пейзаж уходит.

## Кто чем владеет

Работаем в одном чекауте на `main`, поэтому каждый трогает только свои пути. `messages/ru.json` и `en.json` общие: только точечные правки в своём разделе, перечитывать перед правкой.

| Зона          | Пути                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------- |
| Модель песни  | `packages/chord-sheet/**`                                                                    |
| Звук ансамбля | `packages/audio/src/band/**`, `packages/audio/src/browser/band-*.ts`                         |
| Экран песни   | `apps/web/src/features/{song,player,zen,rhythm,tab}/**`, страницы `song*`                    |
| Каталог       | `apps/web/src/features/{songs,library}/**`, API `songs`, `search`, `library`, service worker |
| Разбор        | `apps/web/src/features/import/**`, `apps/api/src/**/transcription*`, страница `songs/import` |
| Процессор     | `apps/web/src/features/processor/**`, страница `processor`                                   |
| Тюнер         | `apps/web/src/features/tuner/**`                                                             |
| Редактор      | `apps/web/src/features/editor/**`, страница `songs/new`                                      |

## Договорённости между зонами

```ts
// packages/chord-sheet
parsePart(part: SongPart): { block: TabBlock; diagnostics: Diagnostic[] }
serializePart(block: TabBlock, notation: PartNotation): string
type ScoreDraft // ответ apps/transcriber, см. его schema.json
songFromDraft(draft: ScoreDraft, options?): { title, artist, content, rhythms, parts, recording, tempo, key, capo, tuning, warnings }
simplifySong(song: { doc, rhythms, parts, capo, tempo }): { doc, rhythms, capo }

// packages/audio, браузер. Позиция всегда в тактах песни (дробное число).
createBandPlayer(): BandPlayer
type BandSong = { doc; rhythms; parts: SongPart[]; bpm; sound: { capo, tuning, voicings }; recording? }
type BandPlayer = {
  load(song: BandSong): Promise<void>
  play(fromBar?: number): Promise<void>; pause(): void; seek(bar: number): void
  readonly state: { playing; bar; durationBars; loading }
  subscribe(listener): () => void           // смена состояния, не каждый кадр
  position(): { bar: number; sec: number }  // читать из requestAnimationFrame
  setSpeed(x); setLoop({ from, to } | null); setMetronome(on); setCountIn(bars)
  setTrack(id, { muted?, solo?, volume?, preset? })  // id партии, "chords" для боя, "stem:<имя>" для стема
  setSource("band" | "stems")               // стемы: звук оригинала, speed без смены высоты
  dispose()
}
```

## Внешний вид

Цвета, радиусы и компоненты берём из `2026-12-23-site-redesign-design.md`: пастельные схемы, Geist, семантические классы, никаких hex. Меньше рамок, плашек и подписей, больше воздуха и самой песни. Тексты короткие, на ты. Проверять в обеих темах, на 390 и 1280 px.

## Проверка

- `bun lint`, `bun fmt --check`, `bun check -b`, тесты своей зоны.
- Локальный сайт уже запущен: http://localhost:3000 (API :4000, вход `demo@chordtune.local`, код `123456`). Не перезапускать и не запускать второй. Скрипт запуска: `~/pet/chordtune-samples/dev.sh`.
- Смотреть глазами: `cd ~/pet/chordtune-samples/tools && LOGIN=1 bun shot.ts /ru/songs/radiohead/creep out.png 390 844 "<js>"`.
- Записи гитары владельца: `~/pet/chordtune-samples/takes`. Черновики разборов: `~/pet/chordtune-samples/drafts`. В репозиторий их не кладём.
