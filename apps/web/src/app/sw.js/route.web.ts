import { workerSource } from "@/service-worker/source";

// Generated once per build, so the time in it is the build's own.
export const dynamic = "force-static";

export function GET() {
  return new Response(workerSource(process.cwd(), Date.now().toString(36)), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      // A proxy that kept this file would keep everyone on an old version.
      "Cache-Control": "no-cache",
    },
  });
}
