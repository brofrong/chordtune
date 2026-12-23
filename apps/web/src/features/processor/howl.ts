/** The engine's own limiter working this hard means the sound feeds itself. */
const HOWL_LIMITING_DB = 3;
const HOWL_OUTPUT = 0.9;
const HOWL_MS = 700;

/**
 * Speakers next to a microphone build up a whistle that never gets quieter by itself. Feed it
 * the meter; it answers true once the output has been pinned to the ceiling for too long.
 */
export function createHowlDetector() {
  let since: number | null = null;
  return (
    { output, limiting }: { output: number; limiting: number },
    now: number,
  ): boolean => {
    if (output < HOWL_OUTPUT && limiting < HOWL_LIMITING_DB) {
      since = null;
      return false;
    }
    since ??= now;
    return now - since >= HOWL_MS;
  };
}
