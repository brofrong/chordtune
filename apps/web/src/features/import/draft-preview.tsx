"use client";

import { chordList, type DraftedSong, parse } from "@chordtune/chord-sheet";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthSheet } from "@/features/auth/auth-sheet";
import { useSession } from "@/features/auth/use-session";
import { songHref } from "@/features/song/links";
import { useRouter } from "@/i18n/navigation";

import { useSaveSong } from "./use-save-song";

const MAX_CHORDS = 12;

/** What came out of the recording or the file, before it becomes a song. */
export function DraftPreview({
  song,
  transcriptionId = null,
  notes = [],
}: {
  song: DraftedSong;
  transcriptionId?: string | null;
  /** What the user should know about the result. */
  notes?: readonly string[];
}) {
  const t = useTranslations("import");
  const tSong = useTranslations("song");
  const tTuner = useTranslations("tuner");
  const router = useRouter();
  const session = useSession();
  const openAuth = useAuthSheet();
  const save = useSaveSong();
  const id = useId();
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [asked, setAsked] = useState<"open" | "edit" | null>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const artistField = useRef<HTMLInputElement>(null);
  const chords = useMemo(
    () => chordList(parse(song.content).doc),
    [song.content],
  );
  const missing = {
    title: asked !== null && !title.trim(),
    artist: asked !== null && !artist.trim(),
  };
  const busy = save.isPending || save.isSuccess;

  const facts = [
    song.key && t("key", { key: song.key }),
    t("tempo", { tempo: song.tempo }),
    song.tuning !== "standard" &&
      tSong("tuning", { name: tTuner(`tunings.guitar.${song.tuning}`) }),
    song.capo > 0 && t("capo", { fret: song.capo }),
  ].filter(Boolean);

  const finish = (next: "open" | "edit") => {
    setAsked(next);
    if (!title.trim() || !artist.trim()) {
      (title.trim() ? artistField : titleField).current?.focus();
      return;
    }
    if (!session.data) {
      openAuth();
      return;
    }
    save.mutate(
      { song, title: title.trim(), artist: artist.trim(), transcriptionId },
      {
        onSuccess: (saved) =>
          next === "open"
            ? router.push(songHref(saved))
            : router.push({
                pathname: "/songs/new",
                query: { edit: saved.id },
              }),
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-7"
      onSubmit={(event) => {
        event.preventDefault();
        finish("open");
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-title`}>{t("songTitle")}</Label>
          <Input
            ref={titleField}
            id={`${id}-title`}
            value={title}
            maxLength={200}
            aria-invalid={missing.title}
            onChange={(event) => setTitle(event.target.value)}
          />
          {missing.title && (
            <p role="alert" className="text-destructive text-sm">
              {t("titleMissing")}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-artist`}>{t("artist")}</Label>
          <Input
            ref={artistField}
            id={`${id}-artist`}
            value={artist}
            maxLength={120}
            aria-invalid={missing.artist}
            onChange={(event) => setArtist(event.target.value)}
          />
          {missing.artist && (
            <p role="alert" className="text-destructive text-sm">
              {t("artistMissing")}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <p className="text-muted-foreground">{facts.join(" · ")}</p>
        {chords.length > 0 && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 font-semibold text-chord text-xl">
            {chords.slice(0, MAX_CHORDS).map((chord) => (
              <span key={chord}>{chord}</span>
            ))}
            {chords.length > MAX_CHORDS && (
              <span className="text-muted-foreground">
                +{chords.length - MAX_CHORDS}
              </span>
            )}
          </p>
        )}
        {song.parts.length > 0 && (
          <p className="text-pretty">
            {song.parts.map((part) => part.name).join(", ")}
          </p>
        )}
        {notes.map((note) => (
          <p key={note} className="text-pretty text-muted-foreground text-sm">
            {note}
          </p>
        ))}
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Button type="submit" size="lg" disabled={busy}>
            {busy && asked === "open" && (
              <LoaderCircle className="animate-spin" />
            )}
            {t("openSong")}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            disabled={busy}
            onClick={() => finish("edit")}
          >
            {busy && asked === "edit" && (
              <LoaderCircle className="animate-spin" />
            )}
            {t("fix")}
          </Button>
        </div>
        {save.isError && (
          <p role="alert" className="text-destructive text-sm">
            {t("saveFailed")}
          </p>
        )}
      </div>
    </form>
  );
}
