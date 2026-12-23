import { authConfig } from "./auth/config";
import { createAuth } from "./auth/create-auth";
import { authSecret } from "./config-store";
import { db } from "./db";
import { env } from "./env";
import { createMailer } from "./mail";
import { search } from "./search/client";
import { deletePrivateArrangements } from "./services/delete-arrangement";
import { transcriptions } from "./services/transcriptions-client";

export const auth = createAuth({
  db,
  // Generated on first start and kept in the database, so deployments need no secret in env.
  secret: await authSecret(db),
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: env.WEB_ORIGINS,
  config: authConfig(env),
  mailer: createMailer({
    smtpUrl: env.SMTP_URL,
    from: env.MAIL_FROM,
    production: process.env.NODE_ENV === "production",
  }),
  beforeDeleteUser: async (userId) => {
    await transcriptions.removeAll(userId);
    await deletePrivateArrangements(db, search, userId);
  },
});

export type Session = typeof auth.$Infer.Session;
