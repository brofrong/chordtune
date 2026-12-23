"use client";

import { rigPreset } from "@chordtune/audio";
import {
  Check,
  ChevronDown,
  FileAudio,
  Loader2,
  Play,
  Square,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { useToast } from "@/components/toast";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { openRecording, playPhrase, stopPhrase } from "./live-rig";
import { type PhraseId, PHRASES } from "./phrases";
import { phraseFor } from "./preset-search";
import { useLiveState } from "./use-live";
import { useTone } from "./use-tone";

const itemClass =
  "flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left font-medium text-sm outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2";

/** Hear the tone without a guitar: a dry phrase, or a recording of one's own, round and round. */
export function TryOut({ className }: { className?: string }) {
  const t = useTranslations("processor");
  const toast = useToast();
  const { phrase, phraseLoading } = useLiveState();
  const tone = useTone();
  // Until something is chosen the phrase follows the tone: a riff for metal, a line for a bass.
  const [picked, setPicked] = useState<PhraseId | null>(null);
  const [open, setOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const choice = phrase ?? picked ?? phraseFor(rigPreset(tone.presetId ?? ""));

  const play = async (id: PhraseId) => {
    setPicked(id);
    setOpen(false);
    if (!(await playPhrase(id))) {
      setPicked(null);
      if (id === "own") file.current?.click();
      else toast(t("phraseFailed"), "error");
    }
  };

  return (
    <div
      className={cn(
        "flex items-center rounded-full md:h-16 md:border md:border-border md:bg-surface md:p-2",
        className,
      )}
    >
      <button
        type="button"
        aria-label={t(phrase ? "stopPhrase" : "playPhrase")}
        title={t(phrase ? "stopPhrase" : "playPhrase")}
        onClick={() => (phrase ? stopPhrase() : void play(choice))}
        className="grid size-14 max-[345px]:size-12 md:size-12 shrink-0 place-items-center rounded-full bg-surface-2 text-chord outline-none transition-colors hover:bg-[color-mix(in_oklab,var(--surface-2),var(--foreground)_8%)] focus-visible:ring-3 focus-visible:ring-ring"
      >
        {phraseLoading ? (
          <Loader2 className="size-5 animate-spin" />
        ) : phrase ? (
          <Square className="size-4 fill-current" />
        ) : (
          <Play className="ml-0.5 size-5 fill-current" />
        )}
      </button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label={t("choosePhrase")}
          className="flex h-14 min-w-0 items-center gap-2 rounded-full px-1 text-left md:h-12 md:flex-1 md:px-3 outline-none focus-visible:ring-3 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1 max-md:hidden">
            <span className="block truncate text-[13px] text-muted-foreground leading-tight">
              {t("withoutGuitar")}
            </span>
            <span className="block truncate font-semibold text-[15px] leading-tight">
              {t(`phrases.${choice}`)}
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 gap-0.5">
          {[...PHRASES, "own" as const].map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => void play(id)}
              className={itemClass}
            >
              <span className="flex-1">{t(`phrases.${id}`)}</span>
              {choice === id && <Check className="size-4 text-chord" />}
            </button>
          ))}
          <button
            type="button"
            onClick={() => file.current?.click()}
            className={cn(itemClass, "text-chord")}
          >
            <FileAudio className="size-4" />
            {t("openRecording")}
          </button>
          <p className="px-3 pt-1 pb-2 text-muted-foreground text-xs">
            {t("recordingHint")}
          </p>
        </PopoverContent>
      </Popover>
      <input
        ref={file}
        type="file"
        accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg"
        className="hidden"
        onChange={(event) => {
          const [chosen] = event.target.files ?? [];
          event.target.value = "";
          if (!chosen) return;
          setPicked("own");
          setOpen(false);
          openRecording(chosen).catch(() => {
            setPicked(null);
            toast(t("badFile"), "error");
          });
        }}
      />
    </div>
  );
}
