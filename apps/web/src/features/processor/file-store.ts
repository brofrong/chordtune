import { type DBSchema, type IDBPDatabase, openDB } from "idb";

/** Sound the player opened from a file. Stays on the device: nothing here is ever uploaded. */
export type SoundFile = {
  name: string;
  sampleRate: number;
  samples: Float32Array<ArrayBuffer>;
};
export type SoundSlot = "recording" | "cabinet";

interface Schema extends DBSchema {
  files: { key: SoundSlot; value: SoundFile };
}

let connection: Promise<IDBPDatabase<Schema>> | null = null;

function db() {
  connection ??= openDB<Schema>("chordtune-processor", 1, {
    upgrade(database) {
      database.createObjectStore("files");
    },
  });
  return connection;
}

export async function loadSound(slot: SoundSlot): Promise<SoundFile | null> {
  try {
    return (await (await db()).get("files", slot)) ?? null;
  } catch {
    return null;
  }
}

export async function storeSound(slot: SoundSlot, file: SoundFile) {
  try {
    await (await db()).put("files", file, slot);
  } catch {
    // No room or private mode: it works until the page is closed.
  }
}
