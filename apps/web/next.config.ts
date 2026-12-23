import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { nativeFingerprint } from "../../scripts/native-fingerprint";
import { INTERNAL_API_URL, resolveApiUrl } from "./src/lib/api";

try {
  process.loadEnvFile("../../.env");
} catch {
  // env comes from the environment in CI and production
}

const buildTarget =
  process.env.BUILD_TARGET === "capacitor" ? "capacitor" : "web";

// Fail the build, not the installed app, when the Capacitor API address is missing or malformed.
if (buildTarget === "capacitor") {
  resolveApiUrl({
    target: "capacitor",
    browserOrigin: null,
    publicApiUrl: process.env.NEXT_PUBLIC_API_URL,
  });
}

const nextConfig: NextConfig = {
  reactCompiler: true,
  // `page.web.tsx` and `route.web.ts` only exist in the web build; the static Capacitor export
  // has no per-song routes and uses `/song?id=` instead, and no server to answer route handlers.
  pageExtensions:
    buildTarget === "web" ? ["web.tsx", "web.ts", "tsx", "ts"] : ["tsx", "ts"],
  // Nothing uses next/image, so the server does without its optimizer and sharp.
  images: { unoptimized: true },
  // The server runs from inside an executable, where files can't be written; pages stay in memory.
  experimental: { isrFlushToDisk: false },
  transpilePackages: ["@chordtune/audio", "@chordtune/chord-sheet"],
  env: {
    NEXT_PUBLIC_BUILD_TARGET: buildTarget,
    // What a live update is compared against: the bundle's own version and native layer.
    ...(buildTarget === "capacitor"
      ? {
          NEXT_PUBLIC_APP_VERSION: JSON.parse(
            readFileSync(
              join(import.meta.dirname, "../../package.json"),
              "utf8",
            ),
          ).version,
          NEXT_PUBLIC_NATIVE_FINGERPRINT: nativeFingerprint(
            import.meta.dirname,
          ),
        }
      : {}),
  },
  ...(buildTarget === "capacitor"
    ? {
        output: "export",
        // Capacitor serves files as-is, so `/ru/` must resolve to `ru/index.html`.
        trailingSlash: true,
      }
    : {
        // The Docker image runs the standalone server; tracing from the repository root picks up
        // the workspace packages.
        output: "standalone",
        outputFileTracingRoot: join(import.meta.dirname, "../.."),
        outputFileTracingExcludes: {
          "*": ["../../node_modules/.bun/{@img,sharp}*/**"],
        },
        // The browser talks to its own origin and Next forwards API calls to the API next to it.
        rewrites: async () => [
          {
            source: "/trpc/:path*",
            destination: `${INTERNAL_API_URL}/trpc/:path*`,
          },
          {
            source: "/api/auth/:path*",
            destination: `${INTERNAL_API_URL}/api/auth/:path*`,
          },
          {
            source: "/transcriptions/:path*",
            destination: `${INTERNAL_API_URL}/transcriptions/:path*`,
          },
        ],
        // Installed apps fetch the live update manifest from their own origin
        // (`https://localhost`); it is public and sent without credentials.
        headers: async () => [
          {
            source: "/mobile/:path*",
            headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
          },
        ],
      }),
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
