import { INTERNAL_API_URL } from "@/lib/api";

const FORWARDED = [
  "authorization",
  "content-length",
  "content-type",
  "cookie",
  "origin",
  "x-forwarded-for",
];

/**
 * Passes a recording on to the API as it arrives. The rewrite that serves the rest of
 * `/transcriptions` keeps a copy of every body in memory and cuts it off at 10 MB.
 */
export async function POST(request: Request) {
  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  try {
    const response = await fetch(
      `${INTERNAL_API_URL}/transcriptions${new URL(request.url).search}`,
      {
        method: "POST",
        headers,
        body: request.body,
        signal: request.signal,
        cache: "no-store",
        duplex: "half",
      } as RequestInit,
    );
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type":
          response.headers.get("content-type") ?? "application/json",
      },
    });
  } catch {
    // The API went away in the middle, or the browser did.
    return Response.json({ error: "network" }, { status: 502 });
  }
}
