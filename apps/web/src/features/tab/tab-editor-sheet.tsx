"use client";

import { MAX_TEMPO, MIN_TEMPO, parseAlphaTex } from "@chordtune/chord-sheet";
import { ChevronDown, Play, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  beatAt,
  type SongSound,
  tabPlayback,
} from "@/features/rhythm/playback";
import type { StrumPlayerControls } from "@/features/rhythm/use-strum-player";

import { readBlockMeta, setBlockMeta } from "./tab-source";
import { TabStaff } from "./tab-staff";

const PREVIEW_ID = "tab-preview";
const TIMES = ["4/4", "3/4", "6/8", "2/4"];
type CheatKey =
  | "note"
  | "duration"
  | "beatDuration"
  | "rest"
  | "chord"
  | "dead"
  | "effects"
  | "bend"
  | "text"
  | "lyrics"
  | "repeat"
  | "meta";
const CHEATS: [code: string, key: CheatKey][] = [
  ["5.3", "note"],
  [":8", "duration"],
  ["5.3.16", "beatDuration"],
  ["r  r.2", "rest"],
  ["(0.5 2.4).4", "chord"],
  ["x.3  -.3", "dead"],
  ["{d} {tu 3} {h} {sl} {pm}", "effects"],
  ["{b (0 4)} {v}", "bend"],
  ['{txt "тише"}', "text"],
  ['\\lyrics "сло-ва _ пес-ни"', "lyrics"],
  ["\\ro … \\rc 2", "repeat"],
  ["\\tempo 140\n\\ts 3 4", "meta"],
];

/** Writes one alphaTex block: the source, a live tablature, problems, and a play button. */
export function TabEditorSheet({
  source,
  bpm,
  sound,
  player,
  onSave,
  onClose,
}: {
  /** `null` keeps the sheet closed. */
  source: string[] | null;
  /** Tempo around the block (section or song); `\tempo` in the block wins. */
  bpm: number;
  sound: SongSound;
  player: StrumPlayerControls;
  onSave: (source: string[]) => void;
  onClose: () => void;
}) {
  const t = useTranslations("tab");
  const [text, setText] = useState(source?.join("\n") ?? "");
  useEffect(() => setText(source?.join("\n") ?? ""), [source]);

  const lines = useMemo(() => text.split("\n"), [text]);
  const { block, diagnostics } = useMemo(() => parseAlphaTex(lines), [lines]);
  const errors = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error",
  );
  const playback = useMemo(
    () => tabPlayback(block, { bpm, ...sound }),
    [block, bpm, sound],
  );
  const previewing = player.playing === PREVIEW_ID;
  const activeBeat = previewing ? beatAt(playback, player.position) : null;
  const time = readBlockMeta(lines, "ts")?.replace(/\s+/, "/") ?? "4/4";

  // Editing while the preview plays would otherwise keep sounding the old notes.
  const editText = (value: string) => {
    if (previewing) {
      player.stop();
    }
    setText(value);
  };

  const setMeta = (command: "tempo" | "ts", value: string | null) =>
    editText(setBlockMeta(lines, command, value).join("\n"));

  const close = () => {
    if (previewing) {
      player.stop();
    }
    onClose();
  };

  const save = () => {
    if (previewing) {
      player.stop();
    }
    const end = lines.findLastIndex((line) => line.trim() !== "");
    onSave(lines.slice(0, end + 1));
  };

  return (
    <Sheet open={source !== null} onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90dvh] max-w-3xl overflow-y-auto"
      >
        {source !== null && (
          <div className="flex flex-col gap-5 p-4 pt-0 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-6">
            <SheetHeader className="px-0 pb-0">
              <SheetTitle>{t("title")}</SheetTitle>
            </SheetHeader>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="tab-tempo">{t("tempo")}</Label>
                <Input
                  id="tab-tempo"
                  type="number"
                  inputMode="numeric"
                  min={MIN_TEMPO}
                  max={MAX_TEMPO}
                  placeholder={String(bpm)}
                  value={readBlockMeta(lines, "tempo") ?? ""}
                  onChange={(event) =>
                    setMeta("tempo", event.target.value || null)
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>{t("time")}</Label>
                <Select
                  value={time}
                  items={TIMES.map((value) => ({ value, label: value }))}
                  onValueChange={(value) =>
                    value &&
                    setMeta(
                      "ts",
                      value === "4/4" ? null : value.replace("/", " "),
                    )
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tab-source">{t("source")}</Label>
              <Textarea
                id="tab-source"
                value={text}
                onChange={(event) => editText(event.target.value)}
                placeholder={t("placeholder")}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                wrap="off"
                className="min-h-36 resize-none overflow-x-auto whitespace-pre rounded-2xl bg-surface px-3.5 py-3 font-mono text-sm leading-6 dark:bg-surface"
              />
            </div>

            <TabStaff
              block={block}
              activeBeat={activeBeat}
              className="rounded-2xl border border-border bg-background p-3"
            />

            {diagnostics.length > 0 && (
              <ul className="flex flex-col gap-1 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-sm">
                {diagnostics.map((diagnostic) => (
                  <li
                    key={`${diagnostic.line}:${diagnostic.col}:${diagnostic.message}`}
                    className={
                      diagnostic.severity === "error"
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }
                  >
                    {t("lineError", {
                      line: diagnostic.line,
                      message: diagnostic.message,
                    })}
                  </li>
                ))}
              </ul>
            )}

            <details className="rounded-2xl border border-border text-sm">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-2xl px-3.5 font-medium outline-none hover:bg-surface-2 focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                {t("cheatsheet")}
                <ChevronDown className="size-4 text-muted-foreground transition-transform in-open:rotate-180" />
              </summary>
              <dl className="flex flex-col gap-2.5 px-3.5 pt-1 pb-3.5 sm:grid sm:grid-cols-[auto_1fr] sm:items-baseline sm:gap-x-4 sm:gap-y-2">
                {CHEATS.map(([code, key]) => (
                  <div key={key} className="sm:contents">
                    <dt className="whitespace-pre-line font-mono text-chord text-xs">
                      {code}
                    </dt>
                    <dd className="text-muted-foreground text-xs">
                      {t(`cheat.${key}`)}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="lg"
                className="w-full text-sm sm:w-auto"
                disabled={playback.notes.length === 0}
                onClick={() =>
                  previewing
                    ? player.stop()
                    : void player.play(PREVIEW_ID, playback.notes)
                }
              >
                {previewing ? <Square /> : <Play />}
                {t("play")}
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="flex-1 text-sm sm:ml-auto sm:flex-none"
                onClick={close}
              >
                {t("cancel")}
              </Button>
              <Button
                size="lg"
                className="flex-1 text-sm sm:flex-none"
                disabled={errors.length > 0}
                onClick={save}
              >
                {t("done")}
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
