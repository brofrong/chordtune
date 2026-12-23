"use client";

import { isScoreDraft, songFromDraft } from "@chordtune/chord-sheet";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { PageTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { useTRPC } from "@/lib/trpc";

import { DraftPreview } from "./draft-preview";
import { faultText } from "./fault";
import { guessName } from "./import-file";
import { Progress } from "./progress";
import { useRemoveTranscription } from "./use-remove-transcription";

const POLL_MS = 1_500;

/** One recording on its way to a song. It goes on without the page, which only looks at it. */
export function TranscriptionView({ id }: { id: string }) {
  const t = useTranslations("import");
  const trpc = useTRPC();
  const router = useRouter();
  const query = useQuery({
    ...trpc.transcriptions.byId.queryOptions({ id }),
    retry: 1,
    refetchInterval: ({ state }) =>
      state.data?.status === "queued" || state.data?.status === "running"
        ? POLL_MS
        : false,
  });
  const remove = useRemoveTranscription();
  const leave = () => router.replace("/songs/import");
  const discard = () => {
    remove.mutate({ id });
    leave();
  };
  const retry = useMutation(
    trpc.transcriptions.createFromUrl.mutationOptions({
      onSuccess: (created) => {
        remove.mutate({ id });
        router.replace({
          pathname: "/songs/import",
          query: { id: created.id },
        });
      },
    }),
  );

  const { data } = query;
  const song = useMemo(() => {
    if (data?.status !== "done" || !isScoreDraft(data.draft)) {
      return null;
    }
    // A file without tags is known only by its name.
    const named = data.youtubeId === null ? guessName(data.title) : null;
    const { draft } = data;
    return songFromDraft(draft, {
      transcriptionId: data.id,
      youtubeId: data.youtubeId,
      ...(named && !draft.artist && named.artist
        ? { artist: named.artist, title: named.title ?? undefined }
        : {}),
    });
  }, [data]);

  if (query.isPending) {
    return <Progress stage={null} share={null} />;
  }
  if (!data) {
    return (
      <Failure text={t("notFound")}>
        <Button size="lg" onClick={leave}>
          {t("another")}
        </Button>
      </Failure>
    );
  }
  if (data.status === "failed" || (data.status === "done" && !song)) {
    return (
      <Failure
        title={data.title}
        text={faultText(t, retry.error?.message ?? data.error)}
      >
        {data.youtubeId && (
          <Button
            size="lg"
            disabled={retry.isPending}
            onClick={() =>
              retry.mutate({ url: `https://youtu.be/${data.youtubeId}` })
            }
          >
            {t("retry")}
          </Button>
        )}
        <Button
          size="lg"
          variant={data.youtubeId ? "secondary" : "default"}
          onClick={discard}
        >
          {t("another")}
        </Button>
      </Failure>
    );
  }
  if (song) {
    return (
      <>
        <PageTitle>{t("ready")}</PageTitle>
        <DraftPreview
          song={song}
          transcriptionId={data.id}
          notes={song.warnings}
        />
      </>
    );
  }
  return (
    <>
      <PageTitle className="break-words">{data.title}</PageTitle>
      <Progress
        stage={data.stage ?? data.status}
        share={data.status === "queued" ? null : data.progress}
      />
      <p className="text-pretty text-muted-foreground text-sm">
        {t("mayLeave")}
      </p>
      <Button
        variant="secondary"
        size="lg"
        className="self-start"
        onClick={discard}
      >
        {t("cancel")}
      </Button>
    </>
  );
}

function Failure({
  title,
  text,
  children,
}: {
  title?: string;
  text: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("import");
  return (
    <>
      <PageTitle className="break-words">{title ?? t("title")}</PageTitle>
      <p role="alert" className="text-pretty text-lg">
        {text}
      </p>
      <div className="flex flex-wrap gap-2.5">{children}</div>
    </>
  );
}
