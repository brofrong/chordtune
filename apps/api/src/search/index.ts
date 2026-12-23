import {
  type EnqueuedTaskPromise,
  type FederatedMultiSearchParams,
  Meilisearch,
} from "meilisearch";

import { otherLayout, otherScript, soundKey } from "../lib/translit";

export type ArtistDoc = {
  id: string;
  name: string;
  slug: string;
  /** The name in the other alphabet, so «лумен» finds LUMEN. */
  nameTranslit: string;
  /** The name as it sounds; see `soundKey`. */
  sound: string;
  songCount: number;
  /** Deezer's 250×250 picture; absent in documents indexed before pictures existed. */
  pictureSmallUrl: string | null;
};

export type ArrangementDoc = {
  id: string;
  songId: string;
  songSlug: string;
  artistId: string;
  artistSlug: string;
  artist: string;
  artistTranslit: string;
  artistPictureSmallUrl: string | null;
  title: string;
  titleTranslit: string;
  /** «Artist title» as it sounds; see `soundKey`. */
  sound: string;
  lyrics: string;
  chords: string[];
  views: number;
  likes: number;
  createdAt: number;
};

export type SongHit = { songId: string; songSlug: string; title: string };

export type SearchHit = {
  id: string;
  songId: string;
  /** The line of the lyrics that matched, when neither the title nor the artist did. */
  line?: string;
};

/** Bump when documents get new fields: the index is rebuilt on the next start. */
export const SEARCH_VERSION = 2;

/** Search is a secondary index: Postgres is the source of truth and can rebuild it any time. */
export type SearchIndex = {
  upsertArtist(doc: ArtistDoc): Promise<void>;
  deleteArtist(id: string): Promise<void>;
  upsertArrangement(doc: ArrangementDoc): Promise<void>;
  deleteArrangement(id: string): Promise<void>;
  searchArtists(q: string, limit?: number): Promise<ArtistDoc[]>;
  searchSongs(artistId: string, q: string, limit?: number): Promise<SongHit[]>;
  search(q: string, limit?: number, artistId?: string): Promise<SearchHit[]>;
  replaceAll(
    artists: ArtistDoc[],
    arrangements: ArrangementDoc[],
  ): Promise<void>;
};

const ARTISTS = "artists";
const ARRANGEMENTS = "arrangements";
const MIN_SOUND = 3;

async function done(task: EnqueuedTaskPromise) {
  const result = await task.waitTask();
  if (result.status === "failed") {
    throw new Error(
      `Meilisearch task ${result.uid} failed: ${result.error?.message}`,
    );
  }
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const value = key(item);
    if (seen.has(value)) {
      return false;
    }
    seen.add(value);
    return true;
  });
}

type Matches = Partial<Record<string, { start: number; length: number }[]>>;

/**
 * The line of the lyrics with most of the matched letters. Match positions are in bytes of UTF-8,
 * so the text is cut as bytes too.
 */
export function matchedLine(lyrics: string, matches: Matches | undefined) {
  if (
    !matches?.lyrics?.length ||
    ["title", "titleTranslit", "artist", "artistTranslit", "sound"].some(
      (field) => matches[field]?.length,
    )
  ) {
    return undefined;
  }
  let best = { text: "", score: 0 };
  let start = 0;
  for (const text of lyrics.split("\n")) {
    const end = start + Buffer.byteLength(text);
    const score = matches.lyrics.reduce(
      (sum, match) =>
        match.start >= start && match.start < end ? sum + match.length : sum,
      0,
    );
    if (score > best.score) {
      best = { text: text.trim(), score };
    }
    start = end + 1;
  }
  return best.text || undefined;
}

/** The query as typed, transliterated and by ear, as federated queries on one index. */
function queries(indexUid: string, q: string, filter?: string) {
  const variants = uniqueBy([q, otherScript(q)], (variant) => variant);
  const typed = variants.map((variant) => ({ indexUid, q: variant, filter }));
  const sound = soundKey(q).trim();
  // An empty query finds everything, and a letter or two sound like half of the songs.
  if (sound.length < MIN_SOUND) {
    return typed;
  }
  return [
    ...typed,
    // The roughest guess, so it counts less than a real match.
    {
      indexUid,
      q: sound,
      filter,
      attributesToSearchOn: ["sound"],
      matchingStrategy: "all" as const,
      federationOptions: { weight: 0.7 },
    },
  ];
}

const ofArtist = (id: string) => `artistId = ${JSON.stringify(id)}`;

export function createMeiliSearch(host: string, apiKey?: string): SearchIndex {
  const client = new Meilisearch({ host, apiKey });
  const artists = client.index<ArtistDoc>(ARTISTS);
  const arrangements = client.index<ArrangementDoc>(ARRANGEMENTS);

  let ready: Promise<void> | null = null;
  const ensureSettings = () => {
    ready ??= Promise.all([
      done(
        artists.updateSettings({
          searchableAttributes: ["name", "nameTranslit", "sound"],
          sortableAttributes: ["songCount"],
        }),
      ),
      done(
        arrangements.updateSettings({
          // Order is weight: the song text matters least.
          searchableAttributes: [
            "artist",
            "artistTranslit",
            "title",
            "titleTranslit",
            "sound",
            "lyrics",
          ],
          filterableAttributes: ["artistId", "chords"],
          sortableAttributes: ["createdAt"],
        }),
      ),
    ]).then(
      () => undefined,
      (error: unknown) => {
        ready = null;
        throw error;
      },
    );
    return ready;
  };

  return {
    async upsertArtist(doc) {
      await ensureSettings();
      await artists.addDocuments([doc], { primaryKey: "id" });
    },

    async deleteArtist(id) {
      await artists.deleteDocument(id);
    },

    async upsertArrangement(doc) {
      await ensureSettings();
      await arrangements.addDocuments([doc], { primaryKey: "id" });
    },

    async deleteArrangement(id) {
      await arrangements.deleteDocument(id);
    },

    async searchArtists(q, limit = 8) {
      await ensureSettings();
      if (!q.trim()) {
        const { hits } = await artists.search("", {
          limit,
          sort: ["songCount:desc"],
        });
        return hits;
      }
      const { hits } = await client.multiSearch<
        FederatedMultiSearchParams,
        ArtistDoc
      >({
        federation: { limit },
        queries: queries(ARTISTS, q),
      });
      return uniqueBy(hits, (hit) => hit.id);
    },

    async searchSongs(artistId, q, limit = 8) {
      await ensureSettings();
      const { hits } = await client.multiSearch<
        FederatedMultiSearchParams,
        ArrangementDoc
      >({
        federation: { limit: 50 },
        queries: queries(ARRANGEMENTS, q, ofArtist(artistId)),
      });
      return uniqueBy(hits, (hit) => hit.songId)
        .slice(0, limit)
        .map(({ songId, songSlug, title }) => ({ songId, songSlug, title }));
    },

    async search(q, limit = 20, artistId) {
      await ensureSettings();
      const filter = artistId && ofArtist(artistId);
      const find = async (text: string) => {
        const { hits } = await client.multiSearch<
          FederatedMultiSearchParams,
          ArrangementDoc
        >({
          federation: { limit },
          queries: queries(ARRANGEMENTS, text, filter).map((query) => ({
            ...query,
            attributesToRetrieve: ["id", "songId", "lyrics"],
            showMatchesPosition: true,
          })),
        });
        return hits;
      };
      let hits = await find(q);
      if (hits.length === 0) {
        // «rhbg» is «крип» typed without switching the keyboard.
        hits = await find(otherLayout(q));
      }
      // A song with several arrangements is one result: they open the same page.
      return uniqueBy(hits, (hit) => hit.songId).map((hit) => ({
        id: hit.id,
        songId: hit.songId,
        line: matchedLine(hit.lyrics, hit._matchesPosition as Matches),
      }));
    },

    async replaceAll(artistDocs, arrangementDocs) {
      await ensureSettings();
      await done(artists.deleteAllDocuments());
      await done(arrangements.deleteAllDocuments());
      if (artistDocs.length > 0) {
        await done(artists.addDocuments(artistDocs, { primaryKey: "id" }));
      }
      if (arrangementDocs.length > 0) {
        await done(
          arrangements.addDocuments(arrangementDocs, { primaryKey: "id" }),
        );
      }
    },
  };
}

/** For tests and for running without Meilisearch. */
export const noopSearch: SearchIndex = {
  upsertArtist: async () => {},
  deleteArtist: async () => {},
  upsertArrangement: async () => {},
  deleteArrangement: async () => {},
  searchArtists: async () => [],
  searchSongs: async () => [],
  search: async () => [],
  replaceAll: async () => {},
};
