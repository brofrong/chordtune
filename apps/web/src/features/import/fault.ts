import type { TranscriptionFault } from "@chordtune/api";
import type { useTranslations } from "next-intl";

/** Reasons that never reach the server. */
type LocalFault = "network" | "unknown-file" | "bad-score" | "no-notes";

const FAULTS = [
  "not-youtube",
  "limit-active",
  "limit-daily",
  "too-large",
  "empty-file",
  "transcriber-away",
  "upload-lost",
  "stale",
  "lost",
  "network",
  "unknown-file",
  "bad-score",
  "no-notes",
] as const satisfies readonly (TranscriptionFault | LocalFault)[];

/**
 * What went wrong, in words: our own reasons are translated, the transcriber's explanations are
 * sentences in Russian and shown as they are, anything else (a stack, a code) is not for people.
 */
export function faultText(
  t: ReturnType<typeof useTranslations<"import">>,
  message: string | null | undefined,
): string {
  const known = FAULTS.find((fault) => fault === message);
  if (known) {
    return t(`faults.${known}`);
  }
  return message && /^[А-ЯЁ][^{}<>]+$/.test(message)
    ? message
    : t("faults.failed");
}
