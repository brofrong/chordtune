/* eslint-disable no-restricted-globals */
/**
 * The service worker of the web build. `app/sw.js/route.web.ts` fills in the constants below and
 * serves it; every build gets its own copy, which is how browsers notice an update.
 *
 * - Pages always come from the network first, so nobody is stuck on an old version. The copies here
 *   are used only when the network fails, and are taken together with their scripts at install time.
 * - Hashed scripts and styles never change, so they are read from the cache first.
 * - API answers are never kept here: songs live in IndexedDB, see `features/library/offline-store`.
 */
const BUILD = "__BUILD__";
/** Files of the band's sound and a hash of their contents. */
const BAND = { version: "__BAND_VERSION__", files: ["__BAND_FILES__"] };

const PREFIX = "chordtune-";
const SHELL = `${PREFIX}shell-${BUILD}`;
const BAND_CACHE = `${PREFIX}band-${BAND.version}`;
const LOCALES = ["ru", "en"];
/** Pages that need nothing from the server to be useful. */
const SHELL_PAGES = [
  "",
  "/songs",
  "/song",
  "/library",
  "/chords",
  "/processor",
];
/** How long a page may take before its copy is shown: a bad connection is worse than none. */
const PAGE_TIMEOUT_MS = 6000;
const PARALLEL = 8;

const shellPaths = [
  "/",
  ...LOCALES.flatMap((locale) =>
    SHELL_PAGES.map((page) => `/${locale}${page}`),
  ),
];
const EXTRAS = ["/icon.svg", "/icons/icon-192.png", "/manifest.webmanifest"];

/** Next answers with `Vary` on its own headers; the copies here have only one variant. */
const MATCH = { ignoreVary: true };

self.addEventListener("install", (event) => {
  // The new version takes over at once: pages open on the old one still find their scripts, since
  // the previous cache is kept.
  event.waitUntil(
    precache()
      .then(renewBand)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(cleanUp().then(() => self.clients.claim()));
});

self.addEventListener("message", (event) => {
  if (event.data === "keep-band") {
    event.waitUntil(keepBand());
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }
  const { pathname } = url;
  if (request.mode === "navigate") {
    if (pathname === "/" || localeOf(pathname)) {
      event.respondWith(page(request, url));
    }
  } else if (pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, SHELL).then(answerTo(request)));
  } else if (BAND.files.includes(pathname)) {
    event.respondWith(cacheFirst(request, BAND_CACHE));
  } else if (EXTRAS.includes(pathname)) {
    event.respondWith(
      fetch(request).catch(async () => (await match(request)) ?? noNetwork()),
    );
  }
});

function localeOf(pathname) {
  const [, first] = pathname.split("/");
  return LOCALES.includes(first) ? first : null;
}

const noNetwork = () => Response.error();

/**
 * A web worker reads its settings from the fragment of its own address, and that is the address of
 * the response when it has one, without the fragment. One made here has none, so the worker gets
 * the address it was started with.
 */
const answerTo = (request) => (response) =>
  request.destination === "worker" || request.destination === "sharedworker"
    ? new Response(response.body, response)
    : response;

/** A copy from any of our caches, the current build's first. */
async function match(request) {
  const shell = await caches.open(SHELL);
  return (
    (await shell.match(request, MATCH)) ?? (await caches.match(request, MATCH))
  );
}

async function cacheFirst(request, name) {
  const copy = await match(request);
  if (copy) {
    return copy;
  }
  const response = await fetch(request);
  // Parts of a file (206) can't be stored, and an error must not be.
  if (response.status === 200) {
    const cache = await caches.open(name);
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function page(request, url) {
  const path = url.pathname.replace(/(.)\/$/, "$1");
  const copy = shellPaths.includes(path)
    ? await (await caches.open(SHELL)).match(path, MATCH)
    : null;
  const song = songPage(path, url.searchParams.get("v"));
  const fallback = copy ?? (song && Response.redirect(song));
  try {
    const response = await (fallback
      ? withTimeout(fetch(request), PAGE_TIMEOUT_MS)
      : fetch(request));
    // The proxy is up but the site behind it is not. For a song any failure will do: it may be on
    // the device even if its author has deleted it.
    const failed = song ? response.status >= 400 : response.status >= 502;
    return fallback && failed ? fallback : response;
  } catch {
    return fallback ?? Response.redirect(`/${localeOf(path) ?? "ru"}/songs`);
  }
}

/** Where to look for a song on the device: its own page is rendered by the server. */
function songPage(path, version) {
  const [, locale, artist, song] =
    /^\/(\w+)\/songs\/([^/]+)\/([^/]+)\/?$/.exec(path) ?? [];
  if (!song) {
    return null;
  }
  return version
    ? `/${locale}/song?v=${encodeURIComponent(version)}`
    : `/${locale}/song?artist=${artist}&song=${song}`;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Everything the shell pages load, now or later: chunks name the chunks they load on demand. */
async function precache() {
  const cache = await caches.open(SHELL);
  const seen = new Set();
  const queue = [];
  const visit = (text) => {
    for (const path of assetsIn(text)) {
      if (!seen.has(path)) {
        seen.add(path);
        queue.push(path);
      }
    }
  };

  await Promise.all(
    shellPaths.map(async (path) => {
      const response = await fetch(path, { cache: "no-store" });
      if (response.status === 404) {
        return;
      }
      if (!response.ok) {
        throw new Error(`${path}: ${response.status}`);
      }
      const html = await response.text();
      visit(html);
      // Built anew: a response that went through a redirect can't answer a navigation.
      await cache.put(
        path,
        new Response(html, {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
      );
    }),
  );
  await Promise.all(EXTRAS.map((path) => cache.add(path).catch(() => {})));

  while (queue.length > 0) {
    await Promise.all(
      queue.splice(0, PARALLEL).map(async (path) => {
        // Most chunks do not change between builds; take them from the previous cache.
        const response = (await match(path)) ?? (await fetch(path));
        if (!response.ok) {
          throw new Error(`${path}: ${response.status}`);
        }
        await cache.put(path, response.clone());
        if (/\.(js|css)$/.test(path)) {
          visit(await response.text());
        }
      }),
    );
  }
}

const ASSET =
  /(?:\/_next\/|\.\.\/|\b)((?:static\/)?(?:chunks|media|css)\/[\w./~()[\]@-]+?\.(?:js|css|woff2|wasm|png|svg|webp|ogg|mp3))\b/g;

/** Addresses of assets in a page, a script (`static/chunks/…`) or a style (`../media/…`). */
function assetsIn(text) {
  return new Set(
    Array.from(
      text.matchAll(ASSET),
      ([, path]) =>
        `/_next/${path.startsWith("static/") ? "" : "static/"}${path}`,
    ),
  );
}

async function cleanUp() {
  const names = await caches.keys();
  const shells = names.filter((name) => name.startsWith(`${PREFIX}shell-`));
  // `caches.keys()` is in the order of creation: the one before ours serves pages still open on it.
  const previous = shells.filter((name) => name !== SHELL).at(-1);
  const oldBands = names.filter(
    (name) => name.startsWith(`${PREFIX}band-`) && name !== BAND_CACHE,
  );
  await Promise.all(
    [
      ...shells.filter((name) => name !== SHELL && name !== previous),
      ...oldBands,
    ].map((name) => caches.delete(name)),
  );
}

/**
 * The sounds were kept for songs on this device, so the new ones are too. Done before the new
 * version takes over: while it does, every page waits for it.
 */
async function renewBand() {
  const names = await caches.keys();
  if (names.some((name) => name.startsWith(`${PREFIX}band-`))) {
    await keepBand().catch(() => {});
  }
}

/** Downloads the sound of the whole band, so a saved song plays without a network. */
async function keepBand() {
  const cache = await caches.open(BAND_CACHE);
  for (const path of BAND.files) {
    if (!(await cache.match(path, MATCH))) {
      await cache.add(path);
    }
  }
}
