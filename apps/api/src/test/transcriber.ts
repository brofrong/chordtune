type Job = {
  status: "queued" | "running" | "done" | "failed";
  stage: string | null;
  progress: number;
  error: string | null;
  draft?: unknown;
  /** What the job was made from. */
  url?: string;
  file?: { name: string; type: string; bytes: Uint8Array };
};

/** `apps/transcriber` over real HTTP, with the work done by hand: tests move `jobs` on. */
export function fakeTranscriber({ token = "secret" } = {}) {
  const jobs = new Map<string, Job>();
  const stem = new TextEncoder().encode("0123456789");
  const state = { down: false, refuse: null as string | null };
  let count = 0;

  const server = Bun.serve({
    port: 0,
    maxRequestBodySize: 1024 * 1024 * 1024,
    async fetch(request) {
      if (state.down) {
        return new Response("down", { status: 503 });
      }
      if (request.headers.get("authorization") !== `Bearer ${token}`) {
        return new Response(null, { status: 401 });
      }
      const [, id, stems, name] = new URL(request.url).pathname
        .split("/")
        .filter(Boolean);
      if (request.method === "POST") {
        const job: Job = {
          status: "queued",
          stage: null,
          progress: 0,
          error: null,
        };
        if (request.headers.get("content-type") === "application/json") {
          job.url = ((await request.json()) as { url: string }).url;
        } else {
          const file = (await request.formData()).get("file") as File;
          job.file = {
            name: file.name,
            type: file.type,
            bytes: new Uint8Array(await file.arrayBuffer()),
          };
        }
        if (state.refuse) {
          return Response.json({ detail: state.refuse }, { status: 422 });
        }
        const created = `job-${++count}`;
        jobs.set(created, job);
        return Response.json({ id: created });
      }
      const job = jobs.get(id ?? "");
      if (!job || !id) {
        return Response.json({ detail: "Not Found" }, { status: 404 });
      }
      if (request.method === "DELETE") {
        jobs.delete(id);
        return new Response(null, { status: 204 });
      }
      if (stems) {
        if (name !== "bass.m4a") {
          return Response.json({ detail: "Not Found" }, { status: 404 });
        }
        const range = /^bytes=(\d+)-(\d+)$/.exec(
          request.headers.get("range") ?? "",
        );
        const headers = {
          "Content-Type": "audio/mp4",
          "Accept-Ranges": "bytes",
        };
        if (!range) {
          return new Response(stem, { headers });
        }
        const [from, to] = [Number(range[1]), Number(range[2])];
        return new Response(stem.slice(from, to + 1), {
          status: 206,
          headers: {
            ...headers,
            "Content-Range": `bytes ${from}-${to}/${stem.length}`,
          },
        });
      }
      const { url: _url, file: _file, ...rest } = job;
      return Response.json(rest);
    },
  });

  return {
    url: server.url.href,
    token,
    jobs,
    state,
    stop: () => server.stop(true),
  };
}
