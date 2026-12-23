import { migrateDatabase } from "./db/migrate";
import { env } from "./env";

// Bring the database up to the schema this code expects before serving any request.
await migrateDatabase();

// Users from before usernames get theirs once; later starts find nothing to do.
const { backfillUsernames } = await import("./auth/username");
const { db } = await import("./db");
await backfillUsernames(db);

// Likewise for what song lists show and filter by.
const { backfillSummaries } = await import("./services/song-summary");
await backfillSummaries(db);

// Imported only now: loading the app reads the auth secret from a table the migrations create.
const { app } = await import("./app");

const { search } = await import("./search/client");
const { upgradeSearch } = await import("./search/documents");
const { backfillArtists } = await import("./services/artist-profile");
const { artistSources } = await import("./services/artist-sources-client");
void upgradeSearch(db, search).then(() =>
  backfillArtists(db, search, artistSources),
);

const { MAX_UPLOAD_BYTES } = await import("./services/transcriptions");
const { transcriptions } = await import("./services/transcriptions-client");

const server = Bun.serve({
  port: env.API_PORT,
  fetch: app.fetch,
  maxRequestBodySize: MAX_UPLOAD_BYTES + 1024 * 1024,
  // An upload waits for the transcriber to take the file in; the default 10 s can be too short.
  idleTimeout: 120,
});
transcriptions.watch();
console.log(`API listens on ${server.url}`);
