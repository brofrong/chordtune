"use client";

import { useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { passkeysQuery } from "@/features/auth/auth-queries";
import { addPasskey } from "@/features/auth/passkeys";
import { usePasskeySupport } from "@/features/auth/use-passkey-support";
import { authClient } from "@/lib/auth-client";

import { Row, Rows, Section } from "./section";
import { useSecurityReport } from "./security-report";
import { describeUserAgent } from "./user-agent";

type Passkey = { id: string; name?: string | null; createdAt: Date | string };

export function PasskeysSection({
  passkeys,
  canRemove,
}: {
  passkeys: Passkey[];
  canRemove: boolean;
}) {
  const t = useTranslations("security");
  const format = useFormatter();
  const report = useSecurityReport();
  const supported = usePasskeySupport();
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: passkeysQuery.queryKey });

  return (
    <Section title={t("passkeys")}>
      {passkeys.length === 0 && (
        <Rows>
          <Row icon={<KeyRound />} title={t("noPasskeys")} />
        </Rows>
      )}
      {passkeys.length > 0 && (
        <Rows>
          {passkeys.map((item) => (
            <Row
              key={item.id}
              icon={<KeyRound />}
              title={item.name || t("passkeyDefaultName")}
              note={format.dateTime(new Date(item.createdAt), {
                dateStyle: "medium",
              })}
            >
              <Button
                variant="ghost"
                size="sm"
                disabled={!canRemove}
                title={canRemove ? undefined : t("lastMethodHint")}
                onClick={async () => {
                  const result = await authClient.passkey.deletePasskey({
                    id: item.id,
                  });
                  report(result.error);
                  await refresh();
                }}
              >
                {t("delete")}
              </Button>
            </Row>
          ))}
        </Rows>
      )}
      {supported && (
        <Button
          variant="secondary"
          className="self-start"
          onClick={async () => {
            const result = await addPasskey(
              describeUserAgent(navigator.userAgent).os ?? undefined,
            );
            // `undefined` means the user cancelled the system sheet — silent, not an error.
            report(result?.error);
            await refresh();
          }}
        >
          {t("addPasskey")}
        </Button>
      )}
    </Section>
  );
}
