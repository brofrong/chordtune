import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Sound files of the band in `public`, by their addresses. */
function bandFiles(root: string): string[] {
  const dir = join(root, "public/band");
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !/\.(md|txt)$/i.test(entry.name))
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(join(root, "public").length)
        .replaceAll("\\", "/"),
    )
    .sort();
}

/** The worker with this build's constants filled in. Runs at build time only. */
export function workerSource(root: string, build: string): string {
  const files = bandFiles(root);
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(file).update(readFileSync(join(root, "public", file)));
  }
  return readFileSync(join(root, "src/service-worker/worker.js"), "utf8")
    .replace("__BUILD__", build)
    .replace("__BAND_VERSION__", hash.digest("hex").slice(0, 12))
    .replace('["__BAND_FILES__"]', JSON.stringify(files));
}
