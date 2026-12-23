"""Audio from YouTube links. Only YouTube hosts are accepted, checked before any request."""

from __future__ import annotations

import re
import shutil
from collections.abc import Callable
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import config

HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}
_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


class DownloadError(ValueError):
    """The link cannot be used. The message is safe to show to the user."""


def video_id(url: str) -> str:
    """The 11-character id. The download URL is rebuilt from it, so nothing else gets through."""
    try:
        parts = urlsplit(url.strip())
        host, port = (parts.hostname or "").lower(), parts.port
    except ValueError:
        raise DownloadError("Некорректная ссылка") from None
    if parts.scheme not in ("http", "https") or host not in HOSTS or port or parts.username:
        raise DownloadError("Поддерживаются только ссылки на YouTube")
    path = [p for p in parts.path.split("/") if p]
    if host == "youtu.be":
        found = path[0] if path else ""
    elif path[:1] == ["watch"]:
        found = parse_qs(parts.query).get("v", [""])[0]
    elif len(path) >= 2 and path[0] in ("shorts", "embed", "live", "v"):
        found = path[1]
    else:
        found = ""
    if not _ID.match(found):
        raise DownloadError("В ссылке нет видео")
    return found


def split_title(title: str, channel: str | None) -> tuple[str | None, str]:
    """(artist, title) from a video title: «Artist - Song (Official Video)»."""
    clean = re.sub(
        r"[(\[][^)\]]*(official|video|audio|lyrics?|remaster|hd|4k|клип|видео|премьера|текст)"
        r"[^)\]]*[)\]]",
        "",
        title,
        flags=re.IGNORECASE,
    )
    clean = re.sub(r"\s*\|\|?\s*(official.*|премьера.*|клип.*)$", "", clean, flags=re.IGNORECASE)
    clean = re.sub(r"\s+", " ", clean).strip(" -–—|")
    m = re.match(r"^(.+?)\s+(?:[-–—]|\|\|?)\s+(.+)$", clean)
    quoted = re.compile(r"^[«\"“](.+?)[»\"”]")
    if m:
        name = quoted.match(m[2])
        return m[1].strip(), (name[1] if name else m[2]).strip(' "«»“”')
    artist = re.sub(r"\s*-\s*Topic$|VEVO$|TV$", "", channel or "").strip() or None
    return artist, clean or title


def fetch(url: str, folder: Path, progress: Callable[[float], None] = lambda _: None) -> dict:
    """Downloads the best audio stream. Returns {path, title, artist}."""
    import yt_dlp

    video = f"https://www.youtube.com/watch?v={video_id(url)}"

    def check(info, *, incomplete=False):
        if info.get("is_live") or info.get("live_status") == "is_upcoming":
            return "Прямые эфиры не поддерживаются"
        if (info.get("duration") or 0) > config.MAX_SECONDS:
            return f"Видео длиннее {config.MAX_SECONDS // 60} минут"
        return None

    def hook(d):
        if d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            if total:
                progress(min(d.get("downloaded_bytes", 0) / total, 1))

    options = {
        "format": "bestaudio/best",
        "outtmpl": str(folder / "download.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "max_filesize": config.MAX_BYTES,
        "match_filter": check,
        "progress_hooks": [hook],
        "retries": 5,
        "extractor_retries": 3,
        "allowed_extractors": ["^youtube$"],
        "cachedir": str(config.CACHE / "yt-dlp"),
        # YouTube hands out working links only after its player script has run.
        "js_runtimes": {n: {} for n in ("deno", "node", "bun") if shutil.which(n)} or {"deno": {}},
    }
    info, last = None, None
    for _ in range(3):  # a 403 on the media link usually goes away with fresh links
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                info = ydl.extract_info(video, download=True)
            break
        except yt_dlp.utils.DownloadError as e:
            last = str(e)
            if "403" not in last and "timed out" not in last:
                break
    files = sorted(p for p in folder.glob("download.*") if p.suffix not in (".part", ".ytdl"))
    if not files:
        reason = check(info) if info else None
        if not reason and last and ("Private" in last or "unavailable" in last):
            reason = "Видео недоступно"
        raise DownloadError(
            reason or "Не удалось скачать звук с YouTube, попробуйте загрузить файл"
        )
    artist, title = split_title(info.get("title") or "", info.get("channel"))
    return {
        "id": video_id(url),
        "path": files[0],
        "title": info.get("track") or title,
        "artist": info.get("artist") or artist,
    }
