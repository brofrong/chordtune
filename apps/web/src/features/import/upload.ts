import { API_URL, authToken } from "@/lib/api";

/** An upload the server answered with a reason, or that never reached it (`network`). */
export class UploadError extends Error {}

/**
 * Sends a recording to be transcribed and returns the id of the transcription. An
 * XMLHttpRequest, because `fetch` does not tell how much of a body has gone.
 */
export function uploadRecording(
  file: File,
  {
    onProgress,
    signal,
  }: { onProgress: (share: number) => void; signal: AbortSignal },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(
      "POST",
      `${API_URL}/transcriptions?name=${encodeURIComponent(file.name)}`,
    );
    request.responseType = "json";
    request.withCredentials = true;
    request.setRequestHeader(
      "Content-Type",
      file.type || "application/octet-stream",
    );
    const token = authToken.get();
    if (token) {
      request.setRequestHeader("Authorization", `Bearer ${token}`);
    }
    request.upload.onprogress = ({ loaded, total }) =>
      onProgress(total > 0 ? loaded / total : 0);
    request.onload = () => {
      const answer = request.response as { id?: string; error?: string } | null;
      if (request.status === 200 && answer?.id) {
        resolve(answer.id);
      } else {
        reject(new UploadError(answer?.error ?? "failed"));
      }
    };
    request.onerror = () => reject(new UploadError("network"));
    request.onabort = () => reject(signal.reason);
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
}
