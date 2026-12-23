"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { authErrorKey } from "@/features/auth/auth-errors";
import { usePathname } from "@/i18n/navigation";

import { passkeysQuery } from "./auth-queries";
import { passkeyOfferStore, shouldOfferPasskey } from "./passkey-offer-state";
import { addPasskey } from "./passkeys";
import { usePasskeySupport } from "./use-passkey-support";
import { useSession } from "./use-session";

/** The tuner, the processor and a song: somebody is playing there. */
const PLAYING = /^\/(processor|song|songs\/[^/]+\/[^/]+)?\/?$/;

/** A one-time nudge after sign-in; closing it means never again on this device. */
export function PasskeyOffer() {
  const t = useTranslations("auth.passkeyOffer");
  const tAuth = useTranslations("auth");
  const toast = useToast();
  const busy = PLAYING.test(usePathname());
  const session = useSession();
  const queryClient = useQueryClient();
  const [dismissed, setDismissed] = useState(() =>
    passkeyOfferStore.dismissed(),
  );
  const signedIn = Boolean(session.data?.user);
  const supported = usePasskeySupport();
  const passkeys = useQuery({
    ...passkeysQuery,
    enabled: signedIn && !dismissed && supported,
  });

  if (
    busy ||
    !shouldOfferPasskey({
      signedIn,
      supported,
      passkeyCount: passkeys.data?.length,
      dismissed,
    })
  ) {
    return null;
  }
  const close = () => {
    passkeyOfferStore.dismiss();
    setDismissed(true);
  };

  return (
    <div className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-border bg-popover p-4 shadow-lg md:bottom-6">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-tile-1 text-on-pastel">
        <KeyRound className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-pretty font-medium">{t("title")}</p>
        <p className="text-pretty text-muted-foreground text-sm">{t("text")}</p>
        <div className="mt-2 flex gap-1">
          <Button
            size="sm"
            onClick={async () => {
              const result = await addPasskey();
              if (result && !result.error) {
                await queryClient.invalidateQueries({
                  queryKey: passkeysQuery.queryKey,
                });
                close();
              } else if (result?.error) {
                toast(tAuth(`errors.${authErrorKey(result.error)}`), "error");
              }
            }}
          >
            {t("add")}
          </Button>
          <Button size="sm" variant="ghost" onClick={close}>
            {t("later")}
          </Button>
        </div>
      </div>
    </div>
  );
}
