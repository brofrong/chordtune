"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, LoaderCircle, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { useAuthSheet } from "@/features/auth/auth-sheet";
import { useSession } from "@/features/auth/use-session";
import { useRouter } from "@/i18n/navigation";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

import { DraftPreview } from "./draft-preview";
import { faultText } from "./fault";
import { fileKind, importFile, type LocalImport } from "./import-file";
import { NoNotes } from "./midi";
import { Progress } from "./progress";
import { RecentList } from "./recent-list";
import { TranscriptionView } from "./transcription-view";
import { uploadRecording } from "./upload";

/** A link or a file in, a song out. `?id=` shows one transcription. */
export function ImportScreen() {
  const id = useSearchParams().get("id");
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-4 pt-5 pb-6 md:gap-8 md:px-8 md:pt-10">
      {id ? <TranscriptionView key={id} id={id} /> : <Start />}
    </div>
  );
}

function Start() {
  const t = useTranslations("import");
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useSession();
  const openAuth = useAuthSheet();
  const capabilities = useQuery({
    ...trpc.transcriptions.capabilities.queryOptions(),
    staleTime: Infinity,
  });
  const [link, setLink] = useState("");
  const [fault, setFault] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ name: string; share: number } | null>(
    null,
  );
  const [local, setLocal] = useState<LocalImport | null>(null);
  const [reading, setReading] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const audio = capabilities.data?.audio ?? false;

  useEffect(() => () => abort.current?.abort(), []);

  const show = (id: string) => {
    void queryClient.invalidateQueries(trpc.transcriptions.list.queryFilter());
    router.push({ pathname: "/songs/import", query: { id } });
  };
  const create = useMutation(
    trpc.transcriptions.createFromUrl.mutationOptions({
      onSuccess: ({ id }) => show(id),
      onError: (error) => setFault(error.message),
    }),
  );

  const take = async (file: File) => {
    setFault(null);
    const kind = fileKind(file);
    if (kind === null || (kind === "audio" && !audio)) {
      setFault("unknown-file");
      return;
    }
    if (kind !== "audio") {
      setReading(true);
      try {
        setLocal(await importFile(file));
      } catch (error) {
        console.warn("The score could not be read", error);
        setFault(error instanceof NoNotes ? "no-notes" : "bad-score");
      }
      setReading(false);
      return;
    }
    if (!session.data) {
      openAuth();
      return;
    }
    if (file.size > (capabilities.data?.maxUploadBytes ?? Infinity)) {
      setFault("too-large");
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setUpload({ name: file.name, share: 0 });
    try {
      const id = await uploadRecording(file, {
        signal: controller.signal,
        onProgress: (share) => setUpload({ name: file.name, share }),
      });
      show(id);
    } catch (error) {
      if (!controller.signal.aborted) {
        setFault(error instanceof Error ? error.message : "failed");
      }
      setUpload(null);
    }
  };

  if (local) {
    return (
      <>
        <PageTitle>{t("ready")}</PageTitle>
        <DraftPreview
          song={local.song}
          notes={[
            ...local.song.warnings,
            ...(local.skipped.length > 0
              ? [t("skipped", { names: local.skipped.join(", ") })]
              : []),
          ]}
        />
      </>
    );
  }
  if (upload) {
    return (
      <>
        <PageTitle className="break-words">{upload.name}</PageTitle>
        <Progress stage="upload" share={upload.share} />
        <Button
          variant="secondary"
          size="lg"
          className="self-start"
          onClick={() => abort.current?.abort()}
        >
          {t("cancel")}
        </Button>
      </>
    );
  }
  return (
    <>
      <PageTitle>{t("title")}</PageTitle>
      <div className="flex flex-col gap-3">
        {audio && (
          <form
            className="flex h-14 items-center gap-2 rounded-full border border-border bg-surface pr-2 pl-5 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
            onSubmit={(event) => {
              event.preventDefault();
              setFault(null);
              if (!session.data) {
                openAuth();
              } else if (link.trim()) {
                create.mutate({ url: link.trim() });
              }
            }}
          >
            <input
              value={link}
              onChange={(event) => {
                setLink(event.target.value);
                setFault(null);
              }}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("link")}
              placeholder={t("link")}
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <Button
              type="submit"
              size="icon"
              aria-label={t("start")}
              disabled={!link.trim() || create.isPending || create.isSuccess}
            >
              {create.isPending ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <ArrowRight />
              )}
            </Button>
          </form>
        )}
        <DropZone
          hint={audio ? t("filesWithAudio") : t("files")}
          busy={reading}
          onFile={(file) => void take(file)}
        />
        {fault && (
          <p role="alert" className="px-1 text-destructive text-sm">
            {faultText(t, fault)}
          </p>
        )}
      </div>
      {session.data && audio && <RecentList />}
    </>
  );
}

function DropZone({
  hint,
  busy,
  onFile,
}: {
  hint: string;
  busy: boolean;
  onFile: (file: File) => void;
}) {
  const t = useTranslations("import");
  const [over, setOver] = useState(false);
  const latest = useRef(onFile);
  latest.current = onFile;

  // The whole page catches the file: one dropped beside the zone would open in the browser.
  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      event.dataTransfer?.types.includes("Files") ?? false;
    const onOver = (event: DragEvent) => {
      if (hasFiles(event)) {
        event.preventDefault();
        setOver(true);
      }
    };
    const onLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) {
        setOver(false);
      }
    };
    const onDrop = (event: DragEvent) => {
      if (hasFiles(event)) {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer?.files[0];
        if (file) {
          latest.current(file);
        }
      }
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    <label
      className={cn(
        "flex min-h-52 cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border border-border border-dashed px-6 py-10 text-center transition-colors hover:bg-surface has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50 md:min-h-64",
        over && "border-ring bg-surface",
      )}
    >
      {/* No `accept`: phones grey out Guitar Pro files, which have no type of their own. */}
      <input
        type="file"
        className="sr-only"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            onFile(file);
          }
        }}
      />
      {busy ? (
        <LoaderCircle className="size-6 animate-spin text-chord" />
      ) : (
        <Upload className="size-6 text-chord" />
      )}
      <span className="font-medium text-lg">
        {over ? t("dropNow") : t("pick")}
      </span>
      <span className="text-balance text-muted-foreground text-sm">{hint}</span>
    </label>
  );
}
