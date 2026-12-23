// The web app imports types only, so the API can be deployed on its own.

export type { AuthMethods, ProviderId } from "./auth/config";
export type { Palette } from "./auth/palette";
export type { TranscriptionFault } from "./services/transcriptions";
export type { AppRouter } from "./trpc/router";
