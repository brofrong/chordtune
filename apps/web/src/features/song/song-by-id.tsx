"use client";

import { useQuery } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";

import {
  findOnDevice,
  type SongAddress,
} from "@/features/library/offline-store";
import { useOnline } from "@/lib/network";
import { useTRPC } from "@/lib/trpc";

import { SongView } from "./song-view";

/**
 * `/song?id=…` in the app, `/song?artist=…&song=…` where the service worker sends a song's address
 * without a network. `/song?v=…` is this very arrangement, even for who has one of their own.
 */
export function SongById() {
  const params = useSearchParams();
  const id = params.get("id");
  const version = params.get("v");
  const artist = params.get("artist");
  const song = params.get("song");
  return (
    <SongByAddress
      address={
        version
          ? { id: version, exact: true }
          : id
            ? { id }
            : artist && song
              ? { artist, song }
              : null
      }
    />
  );
}

/**
 * The song page that needs no server to render. Shows the copy on the device at once and the
 * fresh one after it; when the server can't be asked the copy is enough.
 */
export function SongByAddress({ address }: { address: SongAddress | null }) {
  const t = useTranslations("song");
  const trpc = useTRPC();
  const online = useOnline();
  const id = address && "id" in address ? address.id : null;
  const slugs = address && "artist" in address ? address : null;

  const local = useQuery({
    queryKey: ["offline-song", address],
    queryFn: () => (address ? findOnDevice(address) : null),
    enabled: address !== null,
    networkMode: "always",
  });
  const byId = useQuery({
    ...trpc.arrangements.byId.queryOptions({
      id: id ?? "",
      preferOwn: Boolean(address && "id" in address && !address.exact),
    }),
    enabled: id !== null && online,
    retry: false,
  });
  const bySlug = useQuery({
    ...trpc.arrangements.bySlug.queryOptions({
      artistSlug: slugs?.artist ?? "",
      songSlug: slugs?.song ?? "",
    }),
    enabled: slugs !== null && online,
    retry: false,
  });
  const remote = id ? byId : bySlug;

  const arrangement = remote.data ?? local.data;
  if (arrangement) {
    return (
      <>
        {!remote.data && (!online || remote.isError) && (
          <p className="mx-auto mt-3 flex w-fit items-center gap-2 rounded-full bg-surface-2 px-3 py-1 text-muted-foreground text-xs">
            <CloudOff className="size-3.5" />
            {t("offlineBanner")}
          </p>
        )}
        {/* Keyed by id: the state of the page must reset when the address switches songs. */}
        <SongView key={arrangement.id} arrangement={arrangement} />
      </>
    );
  }
  const waiting = local.isPending || (online && remote.isPending);
  return (
    <p className="mx-auto w-full max-w-2xl px-4 py-8 text-muted-foreground">
      {!address
        ? t("notFound")
        : waiting
          ? t("loading")
          : online && remote.error?.data
            ? t("notFound")
            : t("noNetwork")}
    </p>
  );
}
