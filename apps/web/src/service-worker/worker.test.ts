import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";

import { workerSource } from "./source";

const ORIGIN = "https://chordtune.test";
const ROOT = join(import.meta.dir, "../..");
const pathOf = (input: string | Request) =>
  new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname;

/** The part of the Cache API the worker uses. */
class FakeCaches {
  all = new Map<string, Map<string, Response>>();
  async open(name: string) {
    const store = this.all.get(name) ?? new Map<string, Response>();
    this.all.set(name, store);
    return {
      match: async (key: string | Request) => store.get(pathOf(key))?.clone(),
      put: async (key: string | Request, value: Response) =>
        void store.set(pathOf(key), value),
      add: async (key: string) => {
        const response = await site.fetch(key);
        if (!response.ok) throw new TypeError("not ok");
        store.set(pathOf(key), response);
      },
    };
  }
  async match(key: string | Request) {
    for (const store of this.all.values()) {
      const found = store.get(pathOf(key));
      if (found) return found.clone();
    }
    return undefined;
  }
  keys = async () => [...this.all.keys()];
  delete = async (name: string) => this.all.delete(name);
}

type Handler = (event: Record<string, unknown>) => void;

/** A site with a page, a chunk that loads another one, and a switch for the network. */
const site = {
  mode: "up" as "up" | "offline" | "no-songs",
  asked: [] as string[],
  files: {} as Record<string, string>,
  fetch: async (input: string | Request): Promise<Response> => {
    const path = pathOf(input);
    site.asked.push(path);
    if (site.mode === "offline") throw new TypeError("no network");
    if (path.split("/").length === 5 && path.includes("/songs/")) {
      return new Response("song", { status: site.mode === "up" ? 200 : 404 });
    }
    const body = path.startsWith("/band/") ? "sound" : site.files[path];
    const response = new Response(body ?? "", {
      status: body === undefined ? 404 : 200,
    });
    Object.defineProperty(response, "url", { value: ORIGIN + path });
    return response;
  },
};

let caches: FakeCaches;

function start(build: string) {
  const handlers: Record<string, Handler> = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  // `Response.redirect` wants a whole address outside of a browser.
  class SiteResponse extends Response {
    static override redirect(url: string) {
      return Response.redirect(new URL(url, ORIGIN).href);
    }
  }
  // The worker is a script for a scope of its own, not a module that could be imported.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function(
    "self",
    "caches",
    "fetch",
    "Response",
    workerSource(ROOT, build),
  )(self, caches, site.fetch, SiteResponse);
  const wait = async (type: string) => {
    let work: Promise<unknown> = Promise.resolve();
    handlers[type]?.({
      waitUntil: (promise: Promise<unknown>) => (work = promise),
    });
    await work;
  };
  return {
    install: () => wait("install"),
    activate: () => wait("activate"),
    /** What the worker answers, or null when it leaves the request to the browser. */
    get: async (path: string, { mode = "navigate", destination = "" } = {}) => {
      let answer: Promise<Response> | null = null;
      handlers.fetch?.({
        request: {
          url: ORIGIN + path,
          method: "GET",
          mode,
          destination,
        },
        respondWith: (promise: Promise<Response>) => (answer = promise),
      });
      return answer as Promise<Response> | null;
    },
  };
}

beforeEach(() => {
  caches = new FakeCaches();
  site.mode = "up";
  site.asked = [];
  site.files = Object.fromEntries(
    [
      "/",
      "/ru",
      "/en",
      "/ru/songs",
      "/en/songs",
      "/ru/song",
      "/ru/library",
    ].map((path) => [
      path,
      `<script src="/_next/static/chunks/a~1.js"></script>`,
    ]),
  );
  site.files["/_next/static/chunks/a~1.js"] =
    `load("static/chunks/lazy_b.js","static/chunks/style.css")`;
  site.files["/_next/static/chunks/lazy_b.js"] = "1";
  site.files["/_next/static/chunks/style.css"] =
    "@font-face{src:url(../media/geist.woff2)}";
  site.files["/_next/static/media/geist.woff2"] = "font";
});

async function installed(build = "one") {
  const worker = start(build);
  await worker.install();
  await worker.activate();
  return worker;
}

describe("offline", () => {
  test("pages come with every script and font they may need", async () => {
    const worker = await installed();
    site.mode = "offline";
    expect(await (await worker.get("/ru/songs"))?.text()).toContain("a~1.js");
    for (const file of ["chunks/lazy_b.js", "media/geist.woff2"]) {
      const answer = await worker.get(`/_next/static/${file}`, {
        mode: "cors",
      });
      expect(answer?.status).toBe(200);
    }
  });

  test("a song's address leads to its copy on the device", async () => {
    const worker = await installed();
    site.mode = "offline";
    const answer = await worker.get("/ru/songs/kino/zvezda");
    expect(answer?.headers.get("Location")).toEndWith(
      "/ru/song?artist=kino&song=zvezda",
    );
    const version = await worker.get("/ru/songs/kino/zvezda?v=a1");
    expect(version?.headers.get("Location")).toEndWith("/ru/song?v=a1");
  });

  test("any other page leads to the songs", async () => {
    const worker = await installed();
    site.mode = "offline";
    const answer = await worker.get("/en/artists/kino");
    expect(answer?.headers.get("Location")).toEndWith("/en/songs");
  });
});

test("with a network pages are always fresh", async () => {
  const worker = await installed();
  site.files["/ru/songs"] = "new";
  expect(await (await worker.get("/ru/songs"))?.text()).toBe("new");
  expect(await (await worker.get("/ru/songs/kino/zvezda"))?.text()).toBe(
    "song",
  );
});

test("a song that fails to load is looked for on the device", async () => {
  const worker = await installed();
  site.mode = "no-songs";
  const answer = await worker.get("/ru/songs/kino/zvezda");
  expect(answer?.status).toBe(302);
});

test("a web worker keeps its own address, where its settings are", async () => {
  const worker = await installed();
  site.files["/_next/static/chunks/new.js"] = "2";
  const load = (destination: string) =>
    worker.get("/_next/static/chunks/new.js", { mode: "cors", destination });
  const answer = await load("worker");
  expect(answer?.url).toBe("");
  expect(await answer?.text()).toBe("2");
});

test("the API is left alone", async () => {
  const worker = await installed();
  expect(await worker.get("/trpc/songs.chart", { mode: "cors" })).toBeNull();
  expect(await worker.get("/api/auth/session", { mode: "cors" })).toBeNull();
});

test("an update keeps the previous version for open pages and no more", async () => {
  await installed("one");
  site.asked = [];
  await installed("two");
  // Scripts that did not change are not downloaded again.
  expect(site.asked.filter((path) => path.startsWith("/_next"))).toEqual([]);
  await installed("three");
  expect(
    (await caches.keys()).filter((name) => name.includes("shell")),
  ).toEqual(["chordtune-shell-two", "chordtune-shell-three"]);
});

test("a version that failed to download does not replace the current one", async () => {
  await installed("one");
  delete site.files["/_next/static/chunks/lazy_b.js"];
  site.files["/ru"] = `<script src="/_next/static/chunks/gone.js"></script>`;
  await expect(start("two").install()).rejects.toThrow("gone.js");
});

test("sounds kept for saved songs are renewed before the new version takes over", async () => {
  const bands = async () =>
    (await caches.keys()).filter((name) => name.includes("band"));
  await installed("one");
  // Nobody kept a song here: the sounds are not downloaded for nothing.
  expect(await bands()).toEqual([]);
  await caches.open("chordtune-band-old");
  const worker = start("two");
  await worker.install();
  expect(site.asked.some((path) => path.startsWith("/band/"))).toBe(true);
  site.asked = [];
  await worker.activate();
  // Pages wait for the activation, so it must not wait for the network.
  expect(site.asked).toEqual([]);
  expect(await bands()).toHaveLength(1);
  expect(await bands()).not.toContain("chordtune-band-old");
});
