"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, Smartphone } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { sessionsQuery } from "@/features/auth/auth-queries";
import { useSession } from "@/features/auth/use-session";
import { authClient } from "@/lib/auth-client";

import { Row, Rows, Section } from "./section";
import { useSecurityReport } from "./security-report";
import { describeUserAgent } from "./user-agent";

export function SessionsSection() {
  const t = useTranslations("security");
  const tProfile = useTranslations("profile");
  const format = useFormatter();
  const now = useNow();
  const session = useSession();
  const queryClient = useQueryClient();
  const sessions = useQuery(sessionsQuery);
  const current = session.data?.session.token;
  const report = useSecurityReport();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey });

  return (
    <Section title={t("sessions")}>
      {sessions.isPending ? (
        <p className="text-muted-foreground text-sm">{tProfile("loading")}</p>
      ) : sessions.isError ? (
        <p className="text-muted-foreground text-sm">
          {tProfile("loadFailed")}
        </p>
      ) : (
        <>
          <Rows>
            {sessions.data.map((item) => {
              const device = describeUserAgent(item.userAgent);
              const label =
                [device.browser, device.os].filter(Boolean).join(" · ") ||
                t("unknownDevice");
              return (
                <Row
                  key={item.id}
                  icon={device.mobile ? <Smartphone /> : <Laptop />}
                  title={label}
                  note={[
                    item.ipAddress,
                    t("lastActive", {
                      date: format.relativeTime(item.updatedAt, now),
                    }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  {item.token === current ? (
                    <Badge variant="secondary">{t("thisDevice")}</Badge>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        const result = await authClient.revokeSession({
                          token: item.token,
                        });
                        report(result.error);
                        await refresh();
                      }}
                    >
                      {t("revoke")}
                    </Button>
                  )}
                </Row>
              );
            })}
          </Rows>
          {sessions.data.length > 1 && (
            <Button
              variant="secondary"
              className="self-start"
              onClick={async () => {
                const result = await authClient.revokeOtherSessions();
                report(result.error);
                await refresh();
              }}
            >
              {t("revokeOthers")}
            </Button>
          )}
        </>
      )}
    </Section>
  );
}
