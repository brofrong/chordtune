import { TRPCError } from "@trpc/server";

/** Search failures surface as SERVICE_UNAVAILABLE so the UI can say «search unavailable». */
export async function fromSearch<T>(query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    console.error("Search failed", error);
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "search-unavailable",
      cause: error,
    });
  }
}
