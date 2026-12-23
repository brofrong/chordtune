import { z } from "zod";

import { parseEmails } from "./services/admin";

const optional = () =>
  z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined);

const schema = z.object({
  DATABASE_URL: z.url(),
  BETTER_AUTH_URL: z.url(),
  API_PORT: z.coerce.number().int().default(4000),
  MEILI_URL: z.url().default("http://localhost:7700"),
  MEILI_KEY: z.string().optional(),
  /** Who may fix artist links, by account email. */
  ADMIN_EMAILS: z.string().default("").transform(parseEmails),
  WEB_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  SMTP_URL: optional(),
  MAIL_FROM: z.string().default("ChordTune <no-reply@localhost>"),
  GOOGLE_CLIENT_ID: optional(),
  GOOGLE_CLIENT_SECRET: optional(),
  YANDEX_CLIENT_ID: optional(),
  YANDEX_CLIENT_SECRET: optional(),
  VK_CLIENT_ID: optional(),
  VK_CLIENT_SECRET: optional(),
  TELEGRAM_BOT_TOKEN: optional(),
  TELEGRAM_BOT_NAME: optional(),
  REVIEW_EMAIL: optional(),
  REVIEW_CODE: optional(),
  /** The service that turns recordings into songs; without it the import of audio is hidden. */
  TRANSCRIBER_URL: optional().pipe(z.url().optional()),
  TRANSCRIBER_TOKEN: optional(),
  APPLE_TEAM_ID: optional(),
  ANDROID_CERT_SHA256: optional(),
});

export const env = schema.parse(process.env);

export type Env = z.infer<typeof schema>;
