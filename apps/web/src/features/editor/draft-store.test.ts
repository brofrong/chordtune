import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";

import {
  dropEditorDraft,
  type EditorDraft,
  NEW_SONG,
  readEditorDraft,
  resetDrafts,
  writeEditorDraft,
} from "./draft-store";
import { EMPTY_DRAFT, saveDraft } from "./use-draft";

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  globalThis.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  } as unknown as Storage;
});
afterEach(resetDrafts);

const draft = (patch: Partial<EditorDraft>): EditorDraft => ({
  ...EMPTY_DRAFT,
  parts: [],
  recording: null,
  text: null,
  base: null,
  savedAt: 100,
  ...patch,
});

test("a draft with parts comes back whole", async () => {
  const kept = draft({ title: "Creep", recording: null, base: "x" });
  await writeEditorDraft("id-1", kept);
  expect(await readEditorDraft("id-1")).toEqual(kept);
  expect(await readEditorDraft(NEW_SONG)).toBeNull();
  await dropEditorDraft("id-1");
  expect(await readEditorDraft("id-1")).toBeNull();
});

test("a draft of an older version is picked up", async () => {
  const { savedAt: _none, ...old } = { ...EMPTY_DRAFT, title: "Old" };
  storage.set("chordtune.draft.new", JSON.stringify(old));
  expect(await readEditorDraft(NEW_SONG)).toMatchObject({
    title: "Old",
    parts: [],
  });
});

test("a note pasted later wins over the draft, an earlier one does not", async () => {
  await writeEditorDraft(NEW_SONG, draft({ title: "Mine", savedAt: 100 }));
  saveDraft({ ...EMPTY_DRAFT, title: "Before" }, 50);
  expect((await readEditorDraft(NEW_SONG))?.title).toBe("Mine");
  saveDraft({ ...EMPTY_DRAFT, title: "Pasted" }, 200);
  expect((await readEditorDraft(NEW_SONG))?.title).toBe("Pasted");
  await dropEditorDraft(NEW_SONG);
  expect(await readEditorDraft(NEW_SONG)).toBeNull();
});

test("a database closed behind the page is opened again", async () => {
  await writeEditorDraft("id-1", draft({ title: "One" }));
  const closed = spyOn(
    IDBDatabase.prototype,
    "transaction",
  ).mockImplementationOnce(() => {
    throw new DOMException("closing", "InvalidStateError");
  });
  await writeEditorDraft("id-1", draft({ title: "Two" }));
  closed.mockRestore();
  expect((await readEditorDraft("id-1"))?.title).toBe("Two");
});
