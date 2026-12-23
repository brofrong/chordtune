"use client";

import type { ProviderId } from "@chordtune/api";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { accountsQuery } from "@/features/auth/auth-queries";
import { startNativeSignIn } from "@/features/auth/native-sign-in";
import { ProviderIcon } from "@/features/auth/provider-icon";
import { linkTelegram } from "@/features/auth/telegram-login";
import { useAuthMethods } from "@/features/auth/use-auth-methods";
import { isCapacitor } from "@/features/song/links";
import { authClient } from "@/lib/auth-client";

import { Row, Rows, Section } from "./section";
import { useSecurityReport } from "./security-report";

type LinkedAccount = { id: string; providerId: string };
type LinkResult = { error?: { code?: string } | null } | undefined;

async function link(
  provider: ProviderId,
  telegramBot: string | undefined,
): Promise<LinkResult> {
  if (isCapacitor) {
    try {
      // The result comes back by deep link; NativeAuthLinks refreshes the queries. A thrown
      // error here only means the app couldn't get a one-time token to hand the browser.
      await startNativeSignIn({ provider, mode: "link" });
    } catch {
      return { error: { code: "FAILED" } };
    }
    return undefined;
  }
  if (provider === "telegram") {
    return telegramBot ? linkTelegram(telegramBot) : undefined;
  }
  // Both ways back land on this page, which reports a `?error=` itself (SecurityView) — without
  // `errorCallbackURL` a failure would end on Better Auth's bare error page.
  const callbackURL = window.location.href;
  return authClient.linkSocial({
    provider,
    callbackURL,
    errorCallbackURL: callbackURL,
  });
}

export function ProvidersSection({
  linked,
  canRemove,
}: {
  linked: LinkedAccount[];
  canRemove: boolean;
}) {
  const t = useTranslations("security");
  const tAuth = useTranslations("auth");
  const report = useSecurityReport();
  const methods = useAuthMethods();
  const queryClient = useQueryClient();
  const providers = methods.data?.providers ?? [];
  if (providers.length === 0) {
    return null;
  }
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey });

  return (
    <Section title={t("services")}>
      <Rows>
        {providers.map((provider) => {
          const account = linked.find((item) => item.providerId === provider);
          return (
            <Row
              key={provider}
              icon={<ProviderIcon provider={provider} />}
              title={tAuth(`providers.${provider}`)}
            >
              {account ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!canRemove}
                  title={canRemove ? undefined : t("lastMethodHint")}
                  onClick={async () => {
                    report(
                      (
                        await authClient.unlinkAccount({
                          accountId: account.id,
                        })
                      ).error,
                    );
                    await refresh();
                  }}
                >
                  {t("unlink")}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    report(
                      (await link(provider, methods.data?.telegramBot?.id))
                        ?.error,
                    );
                    await refresh();
                  }}
                >
                  {t("link")}
                </Button>
              )}
            </Row>
          );
        })}
      </Rows>
    </Section>
  );
}
