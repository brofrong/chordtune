"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { dropEditorDraft } from "@/features/editor/draft-store";
import {
  forgetSong,
  OFFLINE_SONGS_KEY,
  VISITED_SONGS_KEY,
} from "@/features/library/offline-store";
import { useRouter } from "@/i18n/navigation";
import { type ArrangementView, useTRPC } from "@/lib/trpc";

import { songSettingsKey } from "./song-settings";

/** Asks, then deletes the author's own arrangement here and on the site. */
export function DeleteSheet({
  arrangement,
  open,
  onOpenChange,
}: {
  arrangement: ArrangementView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("song");
  const trpc = useTRPC();
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { id } = arrangement;
  const remove = useMutation(
    trpc.arrangements.delete.mutationOptions({
      onSuccess: async () => {
        // The song is gone from the site already; a device that refuses storage changes nothing.
        await Promise.allSettled([forgetSong(id), dropEditorDraft(id)]);
        try {
          localStorage.removeItem(songSettingsKey(id));
        } catch {
          // storage can be unavailable in private mode
        }
        for (const queryKey of [OFFLINE_SONGS_KEY, VISITED_SONGS_KEY]) {
          void queryClient.invalidateQueries({ queryKey });
        }
        for (const part of [
          trpc.library,
          trpc.songs,
          trpc.artists,
          trpc.profile,
          trpc.transcriptions,
        ]) {
          void queryClient.invalidateQueries(part.pathFilter());
        }
        toast(t("delete.done"));
        router.replace("/library");
      },
      onError: () => toast(t("actionFailed"), "error"),
    }),
  );
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-md">
        <SheetHeader>
          <SheetTitle>{t("delete.title")}</SheetTitle>
          <SheetDescription>
            {t(
              arrangement.status === "draft"
                ? "delete.private"
                : "delete.public",
            )}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-2 p-4 pt-0 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <Button
            size="lg"
            variant="destructive"
            disabled={remove.isPending || remove.isSuccess}
            onClick={() => remove.mutate({ id })}
          >
            {t("delete.confirm")}
          </Button>
          <Button size="lg" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("delete.cancel")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
