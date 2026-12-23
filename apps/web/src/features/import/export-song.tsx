"use client";

import { songMidi } from "@chordtune/audio";
import { isSongTuningId, parse, serializeSong } from "@chordtune/chord-sheet";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";

import { DEFAULT_BPM, songSound } from "@/features/rhythm/playback";
import type { ArrangementView } from "@/lib/trpc";

/** The song as files for other programs: MIDI, and the text it can be read back from. */
export function ExportSong({
  arrangement,
  children,
}: {
  arrangement: ArrangementView;
  /** One more way out of the app, after the files. */
  children?: React.ReactNode;
}) {
  const t = useTranslations("import");
  const { artist, song, tempo, tuning } = arrangement;
  const name = `${artist.name} - ${song.title}`;

  const midi = () =>
    songMidi(
      {
        doc: parse(arrangement.content).doc,
        rhythms: arrangement.rhythms,
        parts: arrangement.parts,
        bpm: tempo ?? DEFAULT_BPM,
        sound: songSound(arrangement),
      },
      { title: name, chords: t("strumming") },
    );
  const text = () =>
    serializeSong({
      ...arrangement,
      title: song.title,
      artist: artist.name,
      tuning: isSongTuningId(tuning) ? tuning : "standard",
    });

  return (
    <div className="flex min-h-11 items-center gap-1 pr-1 pl-3">
      <span className="flex-1">{t("export")}</span>
      <Format
        label="MIDI"
        onClick={() => save(`${name}.mid`, midi(), "audio/midi")}
      />
      <Format
        label={t("asText")}
        onClick={() => save(`${name}.txt`, text(), "text/plain;charset=utf-8")}
      />
      {children}
    </div>
  );
}

function Format({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-10 items-center gap-1.5 rounded-full px-3 text-muted-foreground outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
    >
      <Download className="size-4" />
      {label}
    </button>
  );
}

function save(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/[\\/:*?"<>|]+/g, " ").trim();
  link.click();
  // Safari reads the file a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
