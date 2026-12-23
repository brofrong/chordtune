"use client";

import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authErrorKey } from "@/features/auth/auth-errors";
import { normalizeOtp, OTP_LENGTH } from "@/features/auth/otp";
import { useSession } from "@/features/auth/use-session";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

import { CARD, Row, Rows, Section } from "./section";

export function EmailSection({ email }: { email: string | null }) {
  const t = useTranslations("security");
  const tAuth = useTranslations("auth");
  const session = useSession();
  const [newEmail, setNewEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (email) {
    return (
      <Section title={t("email")}>
        <Rows>
          <Row icon={<Mail />} title={email} />
        </Rows>
      </Section>
    );
  }

  // A taken address is refused up front with `EMAIL_TAKEN` (apps/api create-auth.ts).
  const message = (failure: { code?: string; status?: number }) =>
    tAuth(`errors.${authErrorKey(failure)}`);

  return (
    <Section title={t("addEmail")}>
      {!sent ? (
        <form
          className={cn(CARD, "flex flex-wrap gap-2 p-3 md:p-4")}
          onSubmit={async (event) => {
            event.preventDefault();
            setError(null);
            const result = await authClient.emailOtp.requestEmailChange({
              newEmail: newEmail.trim(),
            });
            if (result.error) {
              setError(message(result.error));
              return;
            }
            setSent(true);
          }}
        >
          <Input
            type="email"
            required
            aria-label={t("email")}
            className="min-w-48 flex-1"
            autoComplete="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
          />
          <Button type="submit" className="h-11 grow sm:grow-0">
            {t("sendCode")}
          </Button>
        </form>
      ) : (
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          aria-label={tAuth("code")}
          placeholder={tAuth("code")}
          value={code}
          onChange={async (event) => {
            const next = normalizeOtp(event.target.value);
            setCode(next);
            if (next.length !== OTP_LENGTH) {
              return;
            }
            const result = await authClient.emailOtp.changeEmail({
              newEmail: newEmail.trim(),
              otp: next,
            });
            if (result.error) {
              setError(message(result.error));
              return;
            }
            await session.refetch();
          }}
        />
      )}
      {error && <p className="text-destructive text-sm">{error}</p>}
    </Section>
  );
}
