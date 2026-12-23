"use client";

import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { SectionTitle } from "@/components/headings";
import { Button } from "@/components/ui/button";
import { songHref } from "@/features/song/links";
import { Link } from "@/i18n/navigation";
import { type RouterOutputs, useTRPC } from "@/lib/trpc";

import { useRemoveTranscription } from "./use-remove-transcription";

const POLL_MS = 4_000;

type Item = RouterOutputs["transcriptions"]["list"][number];
const isActive = ({ status }: Item) =>
  status === "queued" || status === "running";

/** The user's recordings, so that one may leave and come back. */
export function RecentList() {
  const t = useTranslations("import");
  const trpc = useTRPC();
  const list = useQuery({
    ...trpc.transcriptions.list.queryOptions(),
    refetchInterval: ({ state }) =>
      state.data?.some(isActive) ? POLL_MS : false,
  });
  if (!list.data?.length) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>{t("yours")}</SectionTitle>
      <ul className="flex flex-col divide-y divide-border">
        {list.data.map((item) => (
          <Row key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}

function Row({ item }: { item: Item }) {
  const t = useTranslations("import");
  const [asking, setAsking] = useState(false);
  const remove = useRemoveTranscription();
  const state = isActive(item)
    ? item.status === "queued"
      ? t("stages.queued")
      : `${Math.floor(item.progress * 100)}%`
    : item.status === "failed"
      ? t("failed")
      : item.song
        ? null
        : t("readyShort");
  return (
    <li className="flex min-h-14 items-center gap-2">
      <Link
        href={
          item.song
            ? songHref(item.song)
            : { pathname: "/songs/import", query: { id: item.id } }
        }
        className="flex min-w-0 flex-1 items-baseline gap-3 rounded-xl py-3 outline-none hover:text-chord focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="min-w-0 flex-1 truncate">{item.title}</span>
        {state && (
          <span className="shrink-0 text-muted-foreground text-sm tabular-nums">
            {state}
          </span>
        )}
      </Link>
      {asking ? (
        <Button
          size="sm"
          variant="destructive"
          disabled={remove.isPending}
          onBlur={() => setAsking(false)}
          onClick={() => remove.mutate({ id: item.id })}
          autoFocus
        >
          {t("removeSure")}
        </Button>
      ) : (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("remove", { title: item.title })}
          onClick={() => setAsking(true)}
        >
          <X />
        </Button>
      )}
    </li>
  );
}
