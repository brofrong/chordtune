const ID_RE = /^[\w-]{11}$/;
const HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/** The video id of any YouTube link (watch, short link, Shorts, embed, live); null for others. */
export function youtubeId(link: string): string | null {
  const text = link.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const [first, second] = url.pathname.split("/").filter(Boolean);
  const id =
    url.hostname === "youtu.be"
      ? first
      : !HOSTS.has(url.hostname)
        ? null
        : ["shorts", "embed", "live", "v"].includes(first ?? "")
          ? second
          : url.searchParams.get("v");
  return id && ID_RE.test(id) ? id : null;
}
