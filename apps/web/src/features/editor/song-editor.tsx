"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/use-session";
import { useRouter } from "@/i18n/navigation";
import { useTRPC } from "@/lib/trpc";

import { dropEditorDraft, NEW_SONG, readEditorDraft } from "./draft-store";
import { EditorScreen, type Opened } from "./editor-screen";
import { EMPTY_SONG, stateOf } from "./editor-state";

/**
 * The editor of a song over the whole screen: the words with chords, every part and the text of it
 * all are views of one song with one undo. `?edit=<id>` opens a saved arrangement.
 */
export function SongEditor() {
  const editId = useSearchParams().get("edit");
  // Another song is another editor, with its own undo.
  return <Loader key={editId ?? NEW_SONG} editId={editId} />;
}

function Loader({ editId }: { editId: string | null }) {
  const t = useTranslations("editor");
  const trpc = useTRPC();
  const router = useRouter();
  const session = useSession();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [version, setVersion] = useState(0);
  const existing = useQuery({
    ...trpc.arrangements.byId.queryOptions({ id: editId ?? "" }),
    enabled: Boolean(editId),
    // Never start editing from a cached copy: saving it would undo the last edit.
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const { data, isFetching, isError } = existing;
  const fresh = editId ? (isFetching ? undefined : data) : null;

  useEffect(() => {
    if (opened || fresh === undefined) {
      return;
    }
    let alive = true;
    void readEditorDraft(editId ?? NEW_SONG).then((draft) => {
      if (!alive) {
        return;
      }
      const base = fresh ? fresh.updatedAt.toISOString() : null;
      const current = !fresh || draft?.base === base;
      const saved = fresh
        ? {
            ...EMPTY_SONG,
            artist: fresh.artist.name,
            title: fresh.song.title,
            capo: fresh.capo,
            tuning: fresh.tuning,
            voicings: fresh.voicings,
            zenMode: fresh.zenMode,
            tempo: fresh.tempo,
            key: fresh.key ?? "",
            notes: fresh.notes,
            rhythms: fresh.rhythms,
            content: fresh.content,
            parts: fresh.parts,
            recording: fresh.recording,
          }
        : EMPTY_SONG;
      setOpened({
        state: stateOf(draft && current ? draft : saved),
        restored: Boolean(draft && current),
        stale: draft && !current ? draft : null,
        base,
      });
    });
    return () => {
      alive = false;
    };
  }, [opened, fresh, editId]);

  if (!opened) {
    return (
      <div className="fixed inset-0 z-[45] flex flex-col items-center justify-center gap-4 bg-background">
        {isError ? (
          <>
            <p className="text-muted-foreground">{t("loadFailed")}</p>
            <Button onClick={() => router.push("/songs")}>{t("close")}</Button>
          </>
        ) : (
          <span className="sr-only">{t("loading")}</span>
        )}
      </div>
    );
  }
  const authorId = data?.author?.id ?? null;
  // Someone else's song is copied, not changed.
  const foreign =
    editId !== null &&
    Boolean(session.data) &&
    authorId !== session.data?.user.id;
  return (
    <EditorScreen
      key={version}
      editId={editId}
      foreign={foreign}
      visibility={foreign ? "draft" : (data?.status ?? "published")}
      opened={opened}
      onReopen={(next) => {
        setOpened(next);
        setVersion(version + 1);
      }}
      onStartOver={() => {
        void dropEditorDraft(editId ?? NEW_SONG).then(() => {
          setOpened(null);
          setVersion(version + 1);
        });
      }}
    />
  );
}
