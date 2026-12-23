"use client";

import type { CapoHint } from "@chordtune/audio";
import {
  MAX_TEMPO,
  MIN_TEMPO,
  SONG_TUNING_IDS,
  songTuning,
} from "@chordtune/chord-sheet";
import { useTranslations } from "next-intl";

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
import { DEFAULT_BPM } from "@/features/rhythm/playback";

import { ArtistField, type DeezerPick } from "./artist-field";
import type { SongFields } from "./editor-state";
import { SongTitleField } from "./song-title-field";

export const MAX_NOTES = 5_000;
const CAPO_FRETS = Array.from({ length: 13 }, (_, fret) => fret);

export function SongMetaSheet({
  open,
  onOpenChange,
  fields,
  onChange,
  capoHints,
  pendingCapo,
  onCapoPick,
  onRecalculate,
  onKeepWritten,
  artistId,
  adds,
  onArtistMatch,
  onDeezerPick,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: SongFields;
  onChange: (patch: Partial<SongFields>) => void;
  capoHints: CapoHint[] | null;
  pendingCapo: { to: number; unreachable: number; brokenTabs: number } | null;
  onCapoPick: (capo: number | null) => void;
  onRecalculate: () => void;
  onKeepWritten: () => void;
  artistId: string | null;
  /** Saving makes a new arrangement rather than changes one. */
  adds: boolean;
  onArtistMatch: (id: string | null) => void;
  onDeezerPick: (pick: DeezerPick | null) => void;
  /** The rhythms of the song. */
  children: React.ReactNode;
}) {
  const t = useTranslations("editor");
  const tTuner = useTranslations("tuner");
  const capoItems = CAPO_FRETS.map((fret) => {
    const hint = capoHints?.find((item) => item.capo === fret);
    const base = fret === 0 ? t("noCapo") : String(fret);
    const tags = [
      hint?.star ? "★" : null,
      hint?.noBarre ? t("noBarre") : null,
    ].filter(Boolean);
    return {
      value: String(fret),
      label: tags.length > 0 ? `${base} · ${tags.join(" · ")}` : base,
    };
  });
  const tuningItems = SONG_TUNING_IDS.map((id) => ({
    value: id,
    label: tTuner(`tunings.guitar.${id}`),
  }));
  const zenItems = [
    { value: "auto", label: t("zenAuto") },
    { value: "inline", label: t("zenInline") },
    { value: "strip", label: t("zenStrip") },
  ];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        // A named song is opened for something else: a keyboard would only cover it.
        initialFocus={!fields.artist.trim()}
        className="mx-auto max-h-[90dvh] max-w-2xl overflow-y-auto"
      >
        <div className="flex flex-col gap-5 p-4 pt-0 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:px-6">
          <SheetHeader className="px-0 pb-0">
            <SheetTitle>{t("metaTitle")}</SheetTitle>
          </SheetHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <ArtistField
              value={fields.artist}
              onValueChange={(artist) => onChange({ artist })}
              onMatch={onArtistMatch}
              onDeezerPick={onDeezerPick}
            />
            <SongTitleField
              value={fields.title}
              onValueChange={(title) => onChange({ title })}
              artistId={artistId}
              adds={adds}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label>{t("tuning")}</Label>
              <Select
                value={fields.tuning}
                items={tuningItems}
                onValueChange={(value) =>
                  onChange({ tuning: songTuning(value).id })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tuningItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>{t("capo")}</Label>
              <Select
                value={String(pendingCapo?.to ?? fields.capo ?? 0)}
                items={capoItems}
                onValueChange={(value) => onCapoPick(Number(value) || null)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {capoItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="song-bpm">{t("bpm")}</Label>
              <Input
                id="song-bpm"
                type="number"
                inputMode="numeric"
                min={MIN_TEMPO}
                max={MAX_TEMPO}
                placeholder={String(DEFAULT_BPM)}
                value={fields.tempo ?? ""}
                onChange={(event) =>
                  onChange({
                    tempo: event.target.value
                      ? Number(event.target.value)
                      : null,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="song-key">{t("key")}</Label>
              <Input
                id="song-key"
                maxLength={8}
                placeholder={t("keyPlaceholder")}
                value={fields.key}
                onChange={(event) => onChange({ key: event.target.value })}
              />
            </div>
          </div>
          {pendingCapo && (
            <div className="flex flex-col gap-2 rounded-2xl border border-chord/40 bg-surface-2 p-3.5 text-sm">
              <p>{t("recalcCapo", { fret: pendingCapo.to })}</p>
              {pendingCapo.unreachable > 0 && (
                <p className="text-destructive text-xs">
                  {t("recalcBlocked", { count: pendingCapo.unreachable })}
                </p>
              )}
              {pendingCapo.brokenTabs > 0 && (
                <p className="text-destructive text-xs">
                  {t("recalcTabError")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={
                    pendingCapo.unreachable > 0 || pendingCapo.brokenTabs > 0
                  }
                  onClick={onRecalculate}
                >
                  {t("recalc")}
                </Button>
                <Button size="sm" variant="outline" onClick={onKeepWritten}>
                  {t("keepWritten")}
                </Button>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label>{t("song.rhythm")}</Label>
            {children}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="song-notes">{t("notes")}</Label>
            <Textarea
              id="song-notes"
              maxLength={MAX_NOTES}
              placeholder={t("notesPlaceholder")}
              className="min-h-24 resize-none rounded-2xl bg-surface px-3.5 py-2.5 dark:bg-surface"
              value={fields.notes}
              onChange={(event) => onChange({ notes: event.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>{t("zenMode")}</Label>
            <Select
              value={fields.zenMode ?? "auto"}
              items={zenItems}
              onValueChange={(value) =>
                onChange({
                  zenMode:
                    value === "inline" || value === "strip" ? value : null,
                })
              }
            >
              <SelectTrigger className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {zenItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
