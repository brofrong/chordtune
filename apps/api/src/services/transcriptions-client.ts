import { db } from "../db";
import { env } from "../env";
import { createTranscriber } from "./transcriber-client";
import { createTranscriptions } from "./transcriptions";

export const transcriptions = createTranscriptions({
  db,
  transcriber: env.TRANSCRIBER_URL
    ? createTranscriber({
        url: env.TRANSCRIBER_URL,
        token: env.TRANSCRIBER_TOKEN,
      })
    : null,
});
