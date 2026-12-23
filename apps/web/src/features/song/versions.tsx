"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Heart } from "lucide-react";
import { useTranslations } from "next-intl";

import { Fold } from "@/features/player/fold";
import { Link } from "@/i18n/navigation";
import { formatCount } from "@/lib/format";
import { type ArrangementView, type RouterOutputs, useTRPC } from "@/lib/trpc";

import { songHref, versionHref } from "./links";

type Version = RouterOutputs["arrangements"]["versions"][number];

const rowClass =
  "flex min-h-11 items-center gap-3 rounded-xl pr-3.5 pl-3 outline-none transition-colors hover:bg-surface-2/50 focus-visible:ring-3 focus-visible:ring-ring";

/** The way to other arrangements of the song, in one row: straight to the only one, or a list. */
export function Versions({
  arrangement,
  versions,
}: {
  arrangement: ArrangementView;
  versions: NonNullable<ArrangementView["versions"]>;
}) {
  const t = useTranslations("song");
  const trpc = useTRPC();
  const { others, yours } = versions;
  const list = useQuery({
    ...trpc.arrangements.versions.queryOptions({ id: arrangement.id }),
    enabled: others > 0,
  });
  if (others === 0) {
    return null;
  }
  const hrefOf = ({ id, yours: own }: Version) => {
    const place = {
      id,
      artistSlug: arrangement.artist.slug,
      songSlug: arrangement.song.slug,
    };
    // Several of their own: only the last one is at the song's address.
    return own && id === yours ? songHref(place) : versionHref(place);
  };

  if (others === 1) {
    const [only] = list.data ?? [];
    const label =
      yours !== null && yours !== arrangement.id
        ? t("versions.yours")
        : arrangement.status === "draft"
          ? t("versions.original")
          : t("versions.other");
    return only ? (
      <Link href={hrefOf(only)} className={rowClass}>
        <span className="shrink-0">{label}</span>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-2.5 text-muted-foreground">
          {!only.yours && (
            <span className="truncate">{only.author ?? t("anonymous")}</span>
          )}
          <Likes count={only.likes} />
        </span>
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
      </Link>
    ) : (
      <span className={rowClass}>{label}</span>
    );
  }

  return (
    <Fold label={t("versions.others")} note={others}>
      {(list.data ?? [])
        .toSorted((a, b) => Number(b.yours) - Number(a.yours))
        .map((version) => (
          <Link key={version.id} href={hrefOf(version)} className={rowClass}>
            <span className="min-w-0 flex-1 truncate">
              {version.yours
                ? t("versions.yours")
                : (version.author ?? t("anonymous"))}
            </span>
            <Likes count={version.likes} />
          </Link>
        ))}
    </Fold>
  );
}

function Likes({ count }: { count: number }) {
  return count > 0 ? (
    <span className="flex shrink-0 items-center gap-1 text-muted-foreground tabular-nums">
      <Heart aria-hidden className="size-3.5" />
      {formatCount(count)}
    </span>
  ) : null;
}
