import "server-only";

import type { AppRouter } from "@chordtune/api";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";

import { API_URL } from "./api";

const client = (headers: Record<string, string> = {}) =>
  createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `${API_URL}/trpc`,
        transformer: superjson,
        headers,
      }),
    ],
  });

/** For server components of the web build; the Capacitor build fetches on the client. */
export const serverTrpc = client();

/** Asks with the cookies of the request, so the API answers as to its viewer. */
export const viewerTrpc = (cookie: string | null) =>
  cookie ? client({ cookie }) : serverTrpc;
