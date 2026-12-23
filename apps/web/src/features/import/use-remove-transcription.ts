import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "@/lib/trpc";

/** Deletes a transcription with its recording; it leaves the list at once. */
export function useRemoveTranscription() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.transcriptions.remove.mutationOptions({
      onMutate: ({ id }) =>
        queryClient.setQueryData(trpc.transcriptions.list.queryKey(), (items) =>
          items?.filter((item) => item.id !== id),
        ),
      onSettled: () =>
        queryClient.invalidateQueries(trpc.transcriptions.list.queryFilter()),
    }),
  );
}
