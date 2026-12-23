/** How the song is shown: words, words with tabs, or the neck from across the room. */
export const PLAYER_VIEWS = ["text", "tabs", "neck"] as const;
export type PlayerView = (typeof PLAYER_VIEWS)[number];

export function isPlayerView(value: unknown): value is PlayerView {
  return (
    typeof value === "string" &&
    (PLAYER_VIEWS as readonly string[]).includes(value)
  );
}
