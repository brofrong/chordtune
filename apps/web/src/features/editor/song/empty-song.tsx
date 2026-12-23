"use client";

import { fromChordsOverLyrics } from "@chordtune/chord-sheet";
import type { SongDoc } from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** A new song starts with its words: typed, or pasted from where they are. */
export function EmptySong({
  onNote,
  onDoc,
  onGrid,
}: {
  /** Takes a pasted note with everything about the song; false when it is just words. */
  onNote: (text: string) => boolean;
  onDoc: (doc: SongDoc) => void;
  onGrid: () => void;
}) {
  const t = useTranslations("editor.song");
  const [text, setText] = useState("");
  const full = text.trim() !== "";
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 px-4 pt-3 pb-4 md:px-8">
      <Textarea
        value={text}
        aria-label={t("pasteLabel")}
        onChange={(event) => setText(event.target.value)}
        onPaste={(event) => {
          if (onNote(event.clipboardData.getData("text/plain"))) {
            event.preventDefault();
          }
        }}
        placeholder={t("pastePlaceholder")}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        className="min-h-40 flex-1 resize-none overflow-auto whitespace-pre rounded-2xl bg-surface px-4 py-3.5 font-mono text-base leading-6 md:text-sm dark:bg-surface"
      />
      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" size="lg" disabled={full} onClick={onGrid}>
          {t("emptyGrid")}
        </Button>
        <Button
          size="lg"
          className="px-6"
          disabled={!full}
          onClick={() => onDoc(fromChordsOverLyrics(text).doc)}
        >
          {t("next")}
        </Button>
      </div>
    </div>
  );
}
