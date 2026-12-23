import type { Palette } from "@chordtune/api";

export const UNSYNCED_KEY = "chordtune.palette.unsynced";

/**
 * Sends the scheme on screen to the account, one request at a time, so quick changes can't land out
 * of order and the last one wins. A choice the account hasn't got yet is remembered with its user,
 * so it is neither replaced by the account's older one nor given to somebody else.
 */
export function createPaletteSaver({
  current,
  send,
  storage,
}: {
  current: () => Palette;
  /** Resolves to whether the account took it. */
  send: (palette: Palette) => Promise<boolean>;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}) {
  let saving: Promise<boolean> | null = null;

  const run = async () => {
    let sent: Palette;
    do {
      sent = current();
      if (!(await send(sent))) {
        return false;
      }
    } while (current() !== sent);
    storage.removeItem(UNSYNCED_KEY);
    return true;
  };

  return {
    isUnsynced: (userId: string) => storage.getItem(UNSYNCED_KEY) === userId,
    save(userId: string): Promise<boolean> {
      storage.setItem(UNSYNCED_KEY, userId);
      saving ??= run().finally(() => {
        saving = null;
      });
      return saving;
    },
  };
}
