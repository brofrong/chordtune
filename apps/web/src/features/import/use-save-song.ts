import { type DraftedSong, isTempo } from "@chordtune/chord-sheet";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTRPC, useTRPCClient } from "@/lib/trpc";

import { withPresets } from "./presets";

const DEEZER_PATIENCE_MS = 3_000;

export type SongToSave = {
  song: DraftedSong;
  title: string;
  artist: string;
  /** The transcription it comes from; `null` for a score read in the browser. */
  transcriptionId: string | null;
};

/**
 * Publishes an imported song. An existing song of that name gets another arrangement: saving
 * matches the artist and the title and never touches what others wrote.
 */
export function useSaveSong() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();

  /** The artist's page and picture come from Deezer; a name it does not know is fine too. */
  const findArtist = async (name: string) => {
    const same = (other: string) => other.toLowerCase() === name.toLowerCase();
    const candidates = await client.artists.searchDeezer
      .query(
        { q: name, includeLinked: true },
        { signal: AbortSignal.timeout(DEEZER_PATIENCE_MS) },
      )
      .catch(() => []);
    const found = candidates.find((candidate) => same(candidate.name));
    return found ? { deezerId: found.deezerId, name } : { name };
  };

  return useMutation({
    mutationFn: async ({
      song,
      title,
      artist,
      transcriptionId,
    }: SongToSave) => {
      const saved = await client.arrangements.create.mutate({
        artist: await findArtist(artist),
        song: { title },
        content: song.content,
        rhythms: song.rhythms,
        capo: song.capo || null,
        tempo: isTempo(song.tempo) ? song.tempo : null,
        key: song.key,
        notes: "",
        tuning: song.tuning,
        voicings: {},
        zenMode: null,
        parts: withPresets(song.parts, {
          artist,
          title,
          byProgram: transcriptionId === null,
        }),
        recording: song.recording.barStarts.length > 0 ? song.recording : null,
      });
      if (transcriptionId) {
        // The song is there already; without the link it could only be made once more.
        await client.transcriptions.link
          .mutate({ id: transcriptionId, arrangementId: saved.id })
          .catch(() => undefined);
      }
      return saved;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries(trpc.songs.pathFilter());
      void queryClient.invalidateQueries(trpc.library.pathFilter());
      void queryClient.invalidateQueries(trpc.transcriptions.pathFilter());
    },
  });
}
