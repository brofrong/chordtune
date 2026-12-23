import type { ArrangementView } from "@/lib/trpc";
import { keepBandOffline } from "@/service-worker/register";

import {
  getFile,
  getOffline,
  pendingChanges,
  putFile,
  reconcileOffline,
  rememberVisited,
  removeOffline,
  saveOffline,
  settleChange,
} from "./offline-store";

/** The account's side of saved songs. */
export type SavedSongsApi = {
  save: (id: string) => Promise<unknown>;
  unsave: (id: string) => Promise<unknown>;
  /** Everything the account has saved, with the time of the last edit. */
  index: () => Promise<{ id: string; updatedAt: Date }[]>;
  song: (id: string) => Promise<ArrangementView>;
  /** The server answered that the song is gone, so asking again is pointless. */
  isGone: (error: unknown) => boolean;
};

const PARALLEL_DOWNLOADS = 4;

/** Keeps the artist's picture on the device; without it the cover shows the initials. */
async function keepPicture(url: string | null | undefined) {
  if (!url || (await getFile(url))) {
    return;
  }
  try {
    const response = await fetch(url);
    if (response.ok) {
      await putFile({ key: url, blob: await response.blob(), songId: null });
    }
  } catch {
    // The song is worth keeping without a picture.
  }
}

/** Puts the song on the device, then tells the account when there is one to tell. */
export async function keepSong(
  arrangement: ArrangementView,
  api: Pick<SavedSongsApi, "save"> | null,
) {
  await saveOffline(arrangement, { pending: true });
  // Asked once a song is worth keeping: the browser then does not clear it to free space.
  void globalThis.navigator?.storage?.persist?.().catch(() => false);
  void keepPicture(arrangement.artist?.pictureSmallUrl);
  keepBandOffline();
  await tell(arrangement.id, api?.save);
}

/** Takes the song off the device and, sooner or later, out of the account. */
export async function dropSong(
  id: string,
  api: Pick<SavedSongsApi, "unsave"> | null,
) {
  await removeOffline(id, { tellAccount: true });
  await tell(id, api?.unsave);
}

/** Without an account or a network the change waits on the device for `syncSaved`. */
async function tell(
  id: string,
  send: ((id: string) => Promise<unknown>) | undefined,
) {
  if (!send) {
    return;
  }
  try {
    await send(id);
    await settleChange(id);
  } catch (error) {
    console.warn("The account will learn about this song later", error);
  }
}

/**
 * Brings the device and the account together: what was saved or removed here goes to the account
 * first, so its list then already has it; after that the device follows the list.
 */
export async function syncSaved(api: SavedSongsApi) {
  const { saved, removed } = await pendingChanges();
  const send = async (id: string, action: (id: string) => Promise<unknown>) => {
    try {
      await action(id);
    } catch (error) {
      if (!api.isGone(error)) {
        throw error;
      }
    }
    await settleChange(id);
  };
  for (const id of removed) {
    await send(id, api.unsave);
  }
  for (const id of saved) {
    await send(id, api.save);
  }

  const since = Date.now();
  const queue = await reconcileOffline(await api.index(), since);
  if (queue.length > 0) {
    keepBandOffline();
  }
  const download = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        const arrangement = await api.song(id);
        await saveOffline(arrangement, { pending: false });
        await keepPicture(arrangement.artist?.pictureSmallUrl);
      } catch (error) {
        if (!api.isGone(error)) {
          throw error;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, download));
}

/** A song just opened: remembered as such, and its saved copy, if there is one, made fresh. */
export async function songOpened(arrangement: ArrangementView) {
  await rememberVisited(arrangement);
  const saved = await getOffline(arrangement.id);
  if (saved) {
    // Pages rendered on the server come without the viewer.
    await saveOffline({ ...arrangement, me: arrangement.me ?? saved.me });
  }
}
