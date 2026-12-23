import { trpcServer } from "@hono/trpc-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { auth } from "./auth";
import { relayPasskeyChallenge } from "./auth/passkey-challenge-header";
import { env } from "./env";
import { withMailFailure } from "./mail/failures";
import { transcriptions } from "./services/transcriptions-client";
import { transcriptionFiles } from "./transcription-files";
import { createContext } from "./trpc/init";
import { appRouter } from "./trpc/router";

/** The biggest song fits several times. Only recordings, which are never held in memory, are bigger. */
const MAX_BODY = 10 * 1024 * 1024;

export const app = new Hono();

app.use("*", logger());
app.use(
  "*",
  cors({
    origin: env.WEB_ORIGINS,
    credentials: true,
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "Range",
      "x-locale",
      "x-passkey-challenge",
    ],
    exposeHeaders: [
      "set-auth-token",
      "x-passkey-challenge",
      "Accept-Ranges",
      "Content-Length",
      "Content-Range",
    ],
  }),
);

const limited = bodyLimit({ maxSize: MAX_BODY });
app.use("/trpc/*", limited);
app.use("/api/auth/*", limited);

app.get("/health", (c) => c.json({ ok: true }));

// Better Auth 1.7 logs and swallows errors thrown from the OTP send callback, so this turns a
// flagged mailer failure into a distinct response instead.
app.on(["GET", "POST"], "/api/auth/*", async (c) => {
  // Must rewrite the request itself, before any plugin hook runs — see relayPasskeyChallenge's
  // own why-comment for why a before-hook can't do this.
  const request = await relayPasskeyChallenge(auth, c.req.raw);
  return withMailFailure(() => auth.handler(request));
});

app.use(
  "/trpc/*",
  trpcServer({
    router: appRouter,
    endpoint: "/trpc",
    createContext: (_options, c) => createContext({ req: c.req.raw }),
  }),
);

app.route(
  "/transcriptions",
  transcriptionFiles({
    transcriptions,
    userId: async (request) => {
      const session = await auth.api.getSession({ headers: request.headers });
      return session?.user.id ?? null;
    },
  }),
);
