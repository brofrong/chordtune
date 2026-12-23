let context: AudioContext | null = null;

/** One AudioContext for all playback, resumed after a user gesture; null outside the browser. */
export async function getAudioContext(): Promise<AudioContext | null> {
  if (typeof window === "undefined") {
    return null;
  }
  context ??= new AudioContext();
  // iOS leaves it `interrupted`, not `suspended`, after a call or a trip to the background.
  if (context.state !== "running") {
    await context.resume();
  }
  return context;
}
