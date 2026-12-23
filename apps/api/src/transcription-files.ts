import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import type { Transcriptions } from "./services/transcriptions";

const STEM_RE = /^[a-z0-9][a-z0-9_-]{0,31}(?:\.[a-z0-9]{1,5})?$/i;
const TYPE_RE = /^[\w.+-]+\/[\w.+-]+$/;
const STEM_HEADERS = [
  "accept-ranges",
  "content-length",
  "content-range",
  "content-type",
  "etag",
  "last-modified",
];

/** The audio of transcriptions, which is too big for tRPC: uploads in, stems out. */
export function transcriptionFiles({
  transcriptions,
  userId,
}: {
  transcriptions: Transcriptions;
  /** Who is asking, `null` for a guest. */
  userId: (request: Request) => Promise<string | null>;
}) {
  const files = new Hono();

  files.onError((error, c) => {
    if (error instanceof TRPCError) {
      return c.json(
        { error: error.message },
        getHTTPStatusCodeFromError(error) as ContentfulStatusCode,
      );
    }
    console.error("Transcription file failed", error);
    return c.json({ error: "INTERNAL_SERVER_ERROR" }, 500);
  });

  const signedIn = async (request: Request) => {
    const id = await userId(request);
    if (!id) {
      throw new TRPCError({ code: "UNAUTHORIZED" });
    }
    return id;
  };

  /** The body is the file itself and `?name=` its name: a form would have to be read whole. */
  files.post("/", async (c) => {
    const request = c.req.raw;
    const user = await signedIn(request);
    if (!request.body) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "empty-file" });
    }
    const length = request.headers.get("content-length");
    const type = request.headers.get("content-type") ?? "";
    return c.json(
      await transcriptions.createFromFile(user, {
        name: (c.req.query("name") ?? "").trim().slice(0, 255) || "audio",
        type: TYPE_RE.test(type) ? type : "application/octet-stream",
        size: length === null ? null : Number(length),
        body: request.body,
      }),
    );
  });

  files.get("/:id/stems/:name", async (c) => {
    const user = await signedIn(c.req.raw);
    const { id, name } = c.req.param();
    if (!STEM_RE.test(name)) {
      throw new TRPCError({ code: "NOT_FOUND" });
    }
    const asked = new Headers();
    for (const header of ["range", "if-range", "if-none-match"]) {
      const value = c.req.header(header);
      if (value) {
        asked.set(header, value);
      }
    }
    const stem = await transcriptions.stem(user, id, name, asked);
    const headers = new Headers({
      "Cache-Control": "private, max-age=86400",
      // Not for the next account that signs in on this device.
      Vary: "Cookie, Authorization",
      "X-Content-Type-Options": "nosniff",
    });
    for (const header of STEM_HEADERS) {
      const value = stem.headers.get(header);
      if (value) {
        headers.set(header, value);
      }
    }
    if (!stem.ok && stem.status !== 304) {
      headers.delete("Cache-Control");
    }
    return new Response(stem.body, { status: stem.status, headers });
  });

  return files;
}
