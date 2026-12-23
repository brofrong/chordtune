import type { SongPart, SongRecording } from "@chordtune/chord-sheet";
import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from "idb";

import { clearDraft, type Draft, loadDraft, saveDraft } from "./use-draft";

const DB_NAME = "chordtune-editor";
export const NEW_SONG = "new";

/** Everything the editor holds, kept on the device until it is saved to the site. */
export type EditorDraft = Draft & {
  parts: SongPart[];
  recording: SongRecording | null;
  /** The text while it has mistakes and cannot become a song. */
  text: string | null;
  /** The saved version the edits were made to; `null` for a new song. */
  base: string | null;
  savedAt: number;
};

interface DraftSchema extends DBSchema {
  /** By `new` or the id of the edited arrangement. */
  drafts: { key: string; value: EditorDraft };
}

let connection: Promise<IDBPDatabase<DraftSchema>> | null = null;

function db() {
  connection ??= openDB<DraftSchema>(DB_NAME, 1, {
    upgrade(database) {
      database.createObjectStore("drafts");
    },
  });
  return connection;
}

/** iOS closes the database of a page that was in the background: open it once more then. */
async function use<T>(
  work: (open: IDBPDatabase<DraftSchema>) => Promise<T>,
): Promise<T> {
  try {
    return await work(await db());
  } catch {
    connection?.then((open) => open.close()).catch(() => {});
    connection = null;
    return work(await db());
  }
}

/** Drops everything; for tests. */
export async function resetDrafts() {
  const open = connection;
  connection = null;
  (await open)?.close();
  await deleteDB(DB_NAME);
}

/**
 * The unsaved song. A new one may also wait in `localStorage`: drafts were kept there before parts
 * existed, and a note pasted on the songs page is still left there. The newer of the two wins.
 */
export async function readEditorDraft(
  key: string,
): Promise<EditorDraft | null> {
  // Private windows may have no database.
  const stored = await use((open) => open.get("drafts", key)).catch(
    () => undefined,
  );
  if (key !== NEW_SONG) {
    return stored ?? null;
  }
  const left = loadDraft();
  if (left && (!stored || (left.savedAt ?? 0) > stored.savedAt)) {
    return {
      ...left,
      parts: [],
      recording: null,
      text: null,
      base: null,
      savedAt: left.savedAt ?? 0,
    };
  }
  return stored ?? null;
}

export async function writeEditorDraft(key: string, draft: EditorDraft) {
  await use((open) => open.put("drafts", draft, key)).catch(() => {
    // Without a database at least the words survive.
    if (key === NEW_SONG) {
      saveDraft(draft, draft.savedAt);
    }
  });
}

export async function dropEditorDraft(key: string) {
  await use((open) => open.delete("drafts", key)).catch(() => {});
  if (key === NEW_SONG) {
    clearDraft();
  }
}
