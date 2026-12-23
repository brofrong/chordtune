"use client";

import {
  alphatexLine,
  chordKey,
  chordList,
  isTempo,
  type Item,
  joinLine,
  type Mark,
  type Rhythm,
  type SongDoc,
  splitLine,
} from "@chordtune/chord-sheet";
import { Pencil, Play, Plus, Square, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PlayingAt, SongSound } from "@/features/rhythm/playback";
import type { StrumPlayerControls } from "@/features/rhythm/use-strum-player";
import { TabView } from "@/features/song/line-view";
import { MarkChip } from "@/features/song/mark-chip";
import { TabEditorSheet } from "@/features/tab/tab-editor-sheet";
import { TabStaff } from "@/features/tab/tab-staff";
import { cn } from "@/lib/utils";

import { ChordPalette } from "./chord-palette";
import {
  addSection,
  insertLine,
  removeLine,
  removeSection,
  setLine,
  setLineItems,
  updateSection,
} from "./doc-edit";

export type ActiveChord = PlayingAt | null;

type Target = {
  section: number;
  line: number;
  pos: number;
  /** Index into the line's marks when editing one. */
  mark: number | null;
  anchor: HTMLElement;
};

const NO_RHYTHM = "-";
const DRAG_THRESHOLD_PX = 6;

export function VisualEditor({
  doc,
  onChange,
  rhythms,
  active,
  playingSection,
  onPlaySection,
  songBpm,
  sound,
  player,
  playingTab,
  onPlayTab,
  onEditVoicing,
}: {
  doc: SongDoc;
  onChange: (doc: SongDoc) => void;
  rhythms: Rhythm[];
  active: ActiveChord;
  playingSection: number | null;
  onPlaySection: (section: number) => void;
  songBpm: number;
  sound: SongSound;
  player: StrumPlayerControls;
  /** `"section:line"` of the tab block that is playing. */
  playingTab: string | null;
  onPlayTab: (section: number, line: number) => void;
  onEditVoicing: (chord: string) => void;
}) {
  const t = useTranslations("editor");
  const [target, setTarget] = useState<Target | null>(null);
  const [editingLine, setEditingLine] = useState<{
    section: number;
    line: number;
  } | null>(null);
  const [editingTab, setEditingTab] = useState<{
    section: number;
    line: number;
  } | null>(null);
  const chords = useMemo(() => chordList(doc), [doc]);
  const rhythmKeys = rhythms.map((rhythm) => rhythm.key);

  const lineItems = (section: number, line: number): Item[] => {
    const found = doc.sections[section]?.lines[line];
    return found?.type === "line" ? found.items : [];
  };

  const editMarks = (
    section: number,
    line: number,
    edit: (text: string, marks: Mark[]) => Mark[],
  ) => {
    const { text, marks } = splitLine(lineItems(section, line));
    onChange(
      setLineItems(doc, section, line, joinLine(text, edit(text, marks))),
    );
  };

  // `playingSection`/`playingTab` are positional ids: inserting or removing a line or a
  // section shifts every later one, so what used to match a playing id now points at a
  // different line. Stop playback first so the play/stop indicator never drifts from reality.
  const reorder = (next: SongDoc) => {
    player.stop();
    onChange(next);
  };

  const currentMark = (() => {
    if (!target || target.mark === null) {
      return null;
    }
    return (
      splitLine(lineItems(target.section, target.line)).marks[target.mark]
        ?.item ?? null
    );
  })();

  const rhythmItems = [
    { value: NO_RHYTHM, label: t("noRhythm") },
    ...rhythmKeys.map((key) => ({ value: key, label: `@${key}` })),
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-sm">{t("visualHint")}</p>
      {doc.sections.length === 0 && (
        <p className="text-muted-foreground text-sm">{t("emptyVisual")}</p>
      )}
      {doc.sections.map((section, sectionIndex) => (
        // Index as key: sections are positional
        <section
          key={sectionIndex}
          className={cn(
            "flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3 transition-colors sm:p-4",
            playingSection === sectionIndex && "border-chord/60",
          )}
        >
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
            <Input
              value={section.label ?? ""}
              placeholder={t("sectionLabel")}
              aria-label={t("sectionLabel")}
              className="-ml-2 h-10 w-0 flex-1 border-transparent bg-transparent px-2 font-semibold text-lg tracking-tight hover:bg-surface-2 md:text-lg"
              onChange={(event) =>
                onChange(
                  updateSection(doc, sectionIndex, {
                    label: event.target.value || null,
                  }),
                )
              }
            />
            {section.label !== null && (
              // Its own row on a phone, between the name and the buttons on wider screens.
              <div className="order-last flex w-full items-center gap-2 sm:order-none sm:mr-1 sm:w-auto">
                <Select
                  value={section.rhythm ?? NO_RHYTHM}
                  items={rhythmItems}
                  onValueChange={(value) =>
                    onChange(
                      updateSection(doc, sectionIndex, {
                        rhythm: value && value !== NO_RHYTHM ? value : null,
                      }),
                    )
                  }
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {rhythmItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <SectionTempo
                  value={section.tempo}
                  songBpm={songBpm}
                  onChange={(tempo) =>
                    onChange(updateSection(doc, sectionIndex, { tempo }))
                  }
                />
              </div>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("playSection")}
              onClick={() => onPlaySection(sectionIndex)}
            >
              {playingSection === sectionIndex ? <Square /> : <Play />}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mr-1.5 text-muted-foreground"
              aria-label={t("removeSection")}
              onClick={() => reorder(removeSection(doc, sectionIndex))}
            >
              <Trash2 />
            </Button>
          </div>

          {section.lines.map((line, lineIndex) => {
            const key = `${sectionIndex}:${lineIndex}`;
            if (line.type === "tab") {
              return <TabView key={key} lines={line.lines} />;
            }
            if (line.type === "alphatex") {
              return (
                <div
                  key={key}
                  // The staff masks its strings with the page colour behind the digits.
                  className="flex flex-col [--background:var(--surface)]"
                >
                  <div className="-mr-1.5 flex items-center">
                    <span className="mr-auto text-muted-foreground text-sm">
                      {t("addTab")}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground"
                      aria-label={t("playTab")}
                      onClick={() => onPlayTab(sectionIndex, lineIndex)}
                    >
                      {playingTab === key ? <Square /> : <Play />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground"
                      aria-label={t("editTab")}
                      onClick={() =>
                        setEditingTab({
                          section: sectionIndex,
                          line: lineIndex,
                        })
                      }
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground"
                      aria-label={t("removeLine")}
                      onClick={() =>
                        reorder(removeLine(doc, sectionIndex, lineIndex))
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <TabStaff
                    block={line.block}
                    activeBeat={
                      active?.section === sectionIndex &&
                      active.line === lineIndex
                        ? active.beat
                        : null
                    }
                  />
                </div>
              );
            }
            const editing =
              editingLine?.section === sectionIndex &&
              editingLine.line === lineIndex;
            return (
              <div key={key} className="flex items-center">
                <div className="min-w-0 flex-1">
                  {editing ? (
                    <LineTextInput
                      initial={splitLine(line.items).text}
                      placeholder={t("lineTextPlaceholder")}
                      onDone={(text) => {
                        const { marks } = splitLine(line.items);
                        onChange(
                          setLineItems(
                            doc,
                            sectionIndex,
                            lineIndex,
                            joinLine(text, marks),
                          ),
                        );
                        setEditingLine(null);
                      }}
                    />
                  ) : (
                    <LineEditor
                      lineKey={key}
                      items={line.items}
                      activeItem={
                        active?.section === sectionIndex &&
                        active.line === lineIndex
                          ? active.item
                          : null
                      }
                      onTap={(pos, mark, anchor) =>
                        setTarget({
                          section: sectionIndex,
                          line: lineIndex,
                          pos,
                          mark,
                          anchor,
                        })
                      }
                      onMove={(mark, pos) =>
                        editMarks(sectionIndex, lineIndex, (_, marks) =>
                          marks.map((m, i) => (i === mark ? { ...m, pos } : m)),
                        )
                      }
                    />
                  )}
                </div>
                <div className="-mr-1.5 ml-1 flex shrink-0 self-end">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground"
                    aria-label={t("editLine")}
                    onClick={() =>
                      setEditingLine({ section: sectionIndex, line: lineIndex })
                    }
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground"
                    aria-label={t("removeLine")}
                    onClick={() =>
                      reorder(removeLine(doc, sectionIndex, lineIndex))
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            );
          })}

          <div className="-ml-2 flex flex-wrap gap-1 self-start">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => {
                const at = section.lines.length;
                reorder(
                  insertLine(doc, sectionIndex, at, {
                    type: "line",
                    items: [],
                  }),
                );
                setEditingLine({ section: sectionIndex, line: at });
              }}
            >
              <Plus />
              {t("addLine")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => {
                const at = section.lines.length;
                reorder(insertLine(doc, sectionIndex, at, alphatexLine([])));
                setEditingTab({ section: sectionIndex, line: at });
              }}
            >
              <Plus />
              {t("addTab")}
            </Button>
          </div>
        </section>
      ))}

      <Button
        variant="outline"
        size="lg"
        className="rounded-2xl border-input border-dashed bg-transparent text-chord text-sm hover:text-chord dark:bg-transparent"
        onClick={() => reorder(addSection(doc, t("defaultSection")))}
      >
        <Plus />
        {t("addSection")}
      </Button>

      <ChordPalette
        key={
          target
            ? `${target.section}:${target.line}:${target.pos}:${target.mark}`
            : "closed"
        }
        anchor={target?.anchor ?? null}
        chords={chords}
        rhythmKeys={rhythmKeys}
        current={currentMark}
        onClose={() => setTarget(null)}
        onPick={(item) => {
          if (target) {
            editMarks(target.section, target.line, (_, marks) =>
              target.mark === null
                ? [...marks, { pos: target.pos, item }]
                : marks.map((m, i) => (i === target.mark ? { ...m, item } : m)),
            );
          }
          setTarget(null);
        }}
        onRemove={() => {
          if (target && target.mark !== null) {
            editMarks(target.section, target.line, (_, marks) =>
              marks.filter((_, i) => i !== target.mark),
            );
          }
          setTarget(null);
        }}
        onVoicing={(chord) => {
          const key = chordKey(chord);
          setTarget(null);
          if (key) {
            onEditVoicing(key);
          }
        }}
      />

      <TabEditorSheet
        source={(() => {
          const line = editingTab
            ? doc.sections[editingTab.section]?.lines[editingTab.line]
            : undefined;
          return line?.type === "alphatex" ? line.source : null;
        })()}
        bpm={
          (editingTab ? doc.sections[editingTab.section]?.tempo : null) ??
          songBpm
        }
        sound={sound}
        player={player}
        onSave={(source) => {
          if (editingTab) {
            onChange(
              setLine(
                doc,
                editingTab.section,
                editingTab.line,
                alphatexLine(source),
              ),
            );
          }
          setEditingTab(null);
        }}
        onClose={() => {
          const line = editingTab
            ? doc.sections[editingTab.section]?.lines[editingTab.line]
            : undefined;
          // A block that was added and never written is dropped.
          if (
            editingTab &&
            line?.type === "alphatex" &&
            line.source.length === 0
          ) {
            reorder(removeLine(doc, editingTab.section, editingTab.line));
          }
          setEditingTab(null);
        }}
      />
    </div>
  );
}

function LineTextInput({
  initial,
  placeholder,
  onDone,
}: {
  initial: string;
  placeholder: string;
  onDone: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <Input
      autoFocus
      value={text}
      placeholder={placeholder}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onDone(text)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onDone(text);
        }
      }}
    />
  );
}

/**
 * A line as tappable letters with its marks above them. Tapping a letter adds a mark there,
 * tapping a mark edits it, dragging a mark onto another letter moves it.
 */
function LineEditor({
  lineKey,
  items,
  activeItem,
  onTap,
  onMove,
}: {
  lineKey: string;
  items: Item[];
  activeItem: number | null;
  onTap: (pos: number, mark: number | null, anchor: HTMLElement) => void;
  onMove: (mark: number, pos: number) => void;
}) {
  const { text, marks } = splitLine(items);
  // Item index of each mark, to match the playback highlight.
  const markItems = items.flatMap((item, index) =>
    item.type === "text" ? [] : [index],
  );
  const [drag, setDrag] = useState<{
    mark: number;
    over: number | null;
  } | null>(null);
  const dragStart = useRef<{ x: number; y: number; moved: boolean } | null>(
    null,
  );
  const suppressClick = useRef(false);

  const positionAt = (x: number, y: number): number | null => {
    const cell = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-pos]");
    return cell?.dataset.line === lineKey ? Number(cell.dataset.pos) : null;
  };

  // Letters grouped by word, so a line wraps between words; the last group holds the final «+».
  const words: number[][] = [[]];
  for (let pos = 0; pos <= text.length; pos++) {
    words.at(-1)?.push(pos);
    if (text[pos] === " " && pos < text.length - 1) {
      words.push([]);
    }
  }

  // A lone chord may hang over the letters after it instead of pushing them apart, as long as the
  // word, up to the next mark, is about as wide as the chord.
  const overhangs = (here: number[], word: number[]): boolean => {
    const mark = marks[here[0] ?? -1];
    if (here.length !== 1 || mark?.item.type !== "chord") {
      return false;
    }
    const wordEnd = (word.at(-1) ?? mark.pos) + 1;
    const next = marks.find((other) => other.pos > mark.pos)?.pos ?? wordEnd;
    return Math.min(next, wordEnd) - mark.pos >= mark.item.chord.length + 1;
  };

  return (
    <div className="flex flex-wrap items-end">
      {words.map((word) => (
        <span key={word[0]} className="flex max-w-full flex-wrap items-end">
          {word.map((pos) => {
            const char = text[pos];
            const here = marks.flatMap((mark, index) =>
              mark.pos === pos ? [index] : [],
            );
            return (
              <span
                key={pos}
                data-pos={pos}
                data-line={lineKey}
                className={cn(
                  "inline-flex flex-col rounded-md",
                  drag?.over === pos && "bg-chord/20",
                )}
              >
                <span
                  className={cn(
                    "flex min-h-5 items-end gap-0.5",
                    overhangs(here, word) && "w-0",
                  )}
                >
                  {here.map((index) => {
                    const mark = marks[index];
                    if (!mark) {
                      return null;
                    }
                    return (
                      <button
                        key={index}
                        type="button"
                        className={cn(
                          "shrink-0 touch-none select-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          drag?.mark === index && "opacity-40",
                        )}
                        onPointerDown={(event) => {
                          // A moved mark is mounted anew and gets no click to clear this.
                          suppressClick.current = false;
                          event.currentTarget.setPointerCapture(
                            event.pointerId,
                          );
                          dragStart.current = {
                            x: event.clientX,
                            y: event.clientY,
                            moved: false,
                          };
                        }}
                        onPointerMove={(event) => {
                          const start = dragStart.current;
                          if (!start) {
                            return;
                          }
                          const distance = Math.hypot(
                            event.clientX - start.x,
                            event.clientY - start.y,
                          );
                          if (start.moved || distance > DRAG_THRESHOLD_PX) {
                            start.moved = true;
                            setDrag({
                              mark: index,
                              over: positionAt(event.clientX, event.clientY),
                            });
                          }
                        }}
                        onPointerUp={(event) => {
                          const start = dragStart.current;
                          dragStart.current = null;
                          if (start?.moved) {
                            suppressClick.current = true;
                            const over = positionAt(
                              event.clientX,
                              event.clientY,
                            );
                            if (over !== null && over !== pos) {
                              onMove(index, over);
                            }
                          }
                          setDrag(null);
                        }}
                        onPointerCancel={() => {
                          dragStart.current = null;
                          setDrag(null);
                        }}
                        onClick={(event) => {
                          if (suppressClick.current) {
                            suppressClick.current = false;
                            return;
                          }
                          onTap(pos, index, event.currentTarget);
                        }}
                      >
                        <MarkChip
                          item={mark.item}
                          active={activeItem === markItems[index]}
                        />
                      </button>
                    );
                  })}
                </span>
                <button
                  type="button"
                  onClick={(event) => onTap(pos, null, event.currentTarget)}
                  className={cn(
                    "whitespace-pre rounded-md text-left leading-6 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                    char === undefined && "min-w-4 text-muted-foreground/50",
                  )}
                >
                  {char === undefined ? "+" : char === " " ? " " : char}
                </button>
              </span>
            );
          })}
        </span>
      ))}
    </div>
  );
}

/** The section's own tempo; empty shows the song tempo and means «as the song». */
function SectionTempo({
  value,
  songBpm,
  onChange,
}: {
  value: number | null;
  songBpm: number;
  onChange: (tempo: number | null) => void;
}) {
  const t = useTranslations("editor");
  const shown = value === null ? "" : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  const commit = () => {
    const tempo = Number(text);
    if (!text) {
      onChange(null);
    } else if (isTempo(tempo)) {
      onChange(tempo);
    } else {
      setText(shown);
    }
  };

  return (
    // Input already carries its own aria-label
    <label className="flex items-center gap-1.5 text-muted-foreground text-xs">
      <Input
        type="number"
        inputMode="numeric"
        aria-label={t("sectionTempo")}
        placeholder={String(songBpm)}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          }
        }}
        className="h-9 w-18 rounded-full px-2 text-center tabular-nums"
      />
      BPM
    </label>
  );
}
