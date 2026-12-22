/**
 * The only program in the Docker image: the API and the web app in one executable
 * (`bun run build:bin`).
 *
 *   chordtune                 the API (:4000 inside) and the web app (:3000)
 *   chordtune reindex         rebuild search from Postgres
 *   chordtune link-artists    photos and descriptions for existing artists
 */
import { join } from "node:path";

const command = process.argv[2];

switch (command) {
  case undefined:
    await serve();
    break;
  case "web":
    process.env.PORT = "3000";
    process.env.HOSTNAME = "0.0.0.0";
    // bun-ignore TS100064 the build:bin script passes the Next server as another entry point
    await import(
      join(import.meta.dir, "../../web/.next/standalone/apps/web/server.js")
    );
    break;
  case "reindex":
    await import("./scripts/reindex");
    break;
  case "link-artists":
    await import("./scripts/link-artists");
    break;
  default:
    console.error(`Unknown command: ${command}`);
    process.exit(2);
}

/**
 * Runs the API here and the web server in a child process. When either exits the other is stopped
 * and the container exits, so the orchestrator restarts the whole thing instead of serving half an
 * app.
 */
async function serve() {
  const web = Bun.spawn([process.execPath, "web"], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  process.on("exit", () => web.kill());
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => web.kill(signal));
  }
  void web.exited.then((status) => process.exit(status || 1));

  await import("./index");
}
