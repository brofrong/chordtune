/** The transcriber cannot be reached or is broken; the same request may work later. */
export class TranscriberAway extends Error {}

/** The transcriber understood the request and refused it; repeating it is pointless. */
export class TranscriberRefused extends Error {}

export type TranscriberJob = {
  status: "queued" | "running" | "done" | "failed";
  stage: string | null;
  /** 0–1. */
  progress: number;
  error: string | null;
  draft: unknown;
};

export type Upload = {
  name: string;
  type: string;
  /** Bytes, when the client said so. */
  size: number | null;
  body: ReadableStream<Uint8Array>;
};

/** The HTTP API of `apps/transcriber`, which may run on another machine. */
export type Transcriber = {
  createFromUrl(url: string): Promise<string>;
  createFromFile(upload: Upload): Promise<string>;
  /** `null` when the service no longer knows the job. */
  getJob(jobId: string): Promise<TranscriberJob | null>;
  removeJob(jobId: string): Promise<void>;
  /** The answer as is, with the bytes unread. */
  getStem(jobId: string, name: string, headers: Headers): Promise<Response>;
};

const TIMEOUT_MS = 15_000;
const JOB_STATUSES = ["queued", "running", "done", "failed"] as const;

export function createTranscriber({
  url,
  token,
}: {
  url: string;
  token?: string;
}): Transcriber {
  const base = url.replace(/\/+$/, "");

  const request = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, { ...init, headers });
    } catch (error) {
      throw new TranscriberAway("Transcriber is unreachable", { cause: error });
    }
    // A wrong token or an overloaded service is ours to fix, not the user's fault.
    if (response.status >= 500 || [401, 403, 429].includes(response.status)) {
      await response.body?.cancel();
      throw new TranscriberAway(`Transcriber answered ${response.status}`);
    }
    return response;
  };

  const createJob = async (init: RequestInit) => {
    const response = await request("/jobs", { method: "POST", ...init });
    if (!response.ok) {
      throw new TranscriberRefused(await refusal(response));
    }
    const { id } = (await response.json()) as { id: unknown };
    return String(id);
  };

  const job = (jobId: string) => `/jobs/${encodeURIComponent(jobId)}`;

  return {
    createFromUrl: (source) =>
      createJob({
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: source }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),

    createFromFile: (upload) => createJob(multipart(upload)),

    async getJob(jobId) {
      const response = await request(job(jobId), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok) {
        throw new TranscriberAway(`Transcriber answered ${response.status}`);
      }
      return toJob(await response.json());
    },

    async removeJob(jobId) {
      const response = await request(job(jobId), {
        method: "DELETE",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
    },

    getStem: (jobId, name, headers) =>
      request(`${job(jobId)}/stems/${encodeURIComponent(name)}`, { headers }),
  };
}

/** FastAPI puts the reason in `detail`: a string, or a list for a malformed request. */
async function refusal(response: Response) {
  const body = (await response.json().catch(() => null)) as {
    detail?: unknown;
  } | null;
  return typeof body?.detail === "string"
    ? body.detail
    : `Transcriber answered ${response.status}`;
}

function toJob(value: unknown): TranscriberJob {
  const raw = value as Record<string, unknown>;
  const status = JOB_STATUSES.find((known) => known === raw.status);
  if (!status) {
    throw new TranscriberAway(`Unknown job status: ${String(raw.status)}`);
  }
  const progress = Number(raw.progress);
  return {
    status,
    stage: typeof raw.stage === "string" ? raw.stage : null,
    progress: Number.isFinite(progress)
      ? Math.min(1, Math.max(0, progress))
      : 0,
    error: typeof raw.error === "string" ? raw.error : null,
    draft: raw.draft ?? null,
  };
}

/**
 * The file as the only part of a multipart form, passed on chunk by chunk: `FormData` would read
 * all of it into memory first.
 */
function multipart({ name, type, size, body }: Upload): RequestInit {
  const boundary = `chordtune-${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  const filename = name.replace(/[\r\n]/g, " ").replaceAll('"', "%22");
  const head = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${boundary}--\r\n`);
  const reader = body.getReader();
  let started = false;
  return {
    headers: {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      ...(size !== null && {
        "Content-Length": String(head.length + size + tail.length),
      }),
    },
    body: new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (!started) {
          started = true;
          controller.enqueue(head);
          return;
        }
        const { done, value } = await reader.read();
        if (done) {
          controller.enqueue(tail);
          controller.close();
        } else {
          controller.enqueue(value);
        }
      },
      cancel: (reason) => reader.cancel(reason),
    }),
    duplex: "half",
  } as RequestInit;
}
