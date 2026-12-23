"""ffmpeg wrappers. Arguments always go as a list, never through a shell."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 44100
# Containers that hold their own sound. Playlists (hls, dash, concat) are left out: one inside an
# upload would make ffmpeg read other files of this server.
FORMATS = (
    "aac,ac3,aiff,amr,ape,asf,au,avi,caf,dsf,eac3,flac,flv,m4a,matroska,mov,mp3,mp4,mpeg,"
    "mpegts,ogg,oma,rm,tak,tta,voc,w64,wav,webm,wv"
)


class AudioError(ValueError):
    """The file cannot be read as audio. The message is safe to show to the user."""


def _run(args: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, stdin=subprocess.DEVNULL, timeout=900)


def _input(path: Path) -> list[str]:
    # Only local files: a crafted playlist inside an upload must not make ffmpeg open URLs.
    return ["-protocol_whitelist", "file", "-format_whitelist", FORMATS, "-i", f"file:{path}"]


def probe(path: Path) -> dict:
    """Duration in seconds and tags of the first audio stream."""
    done = _run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries"]
        + ["stream=codec_type,duration:format=duration:format_tags=title,artist", "-of", "json"]
        + _input(path)
    )
    info = json.loads(done.stdout or b"{}")
    streams = info.get("streams") or []
    if done.returncode or not streams:
        raise AudioError("В файле нет звуковой дорожки, которую можно прочитать")
    fmt = info.get("format", {})
    tags = {k.lower(): v for k, v in (fmt.get("tags") or {}).items()}
    duration = float(fmt.get("duration") or streams[0].get("duration") or 0)
    return {"duration": duration, "title": tags.get("title"), "artist": tags.get("artist")}


def decode(path: Path, out: Path, max_seconds: float | None = None) -> np.ndarray:
    """Decode to a 44.1 kHz stereo wav and return it as (samples, 2) float32."""
    limit = ["-t", str(max_seconds)] if max_seconds else []
    done = _run(
        ["ffmpeg", "-nostdin", "-v", "error", "-y", *_input(path), *limit, "-map", "0:a:0", "-vn"]
        + ["-ac", "2", "-ar", str(RATE), "-c:a", "pcm_f32le", f"file:{out}"]
    )
    if done.returncode or not out.exists():
        raise AudioError("Не удалось прочитать аудиофайл")
    data, _ = sf.read(out, dtype="float32", always_2d=True)
    if len(data) < RATE // 2:
        raise AudioError("Запись слишком короткая")
    return data


def encode_m4a(data: np.ndarray, path: Path, kbps: int = 96) -> None:
    raw = np.ascontiguousarray(np.clip(data, -1, 1), dtype="<f4").tobytes()
    done = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE)]
        + ["-ac", str(data.shape[1]), "-i", "pipe:0", "-c:a", "aac", "-b:a", f"{kbps}k"]
        + ["-movflags", "+faststart", f"file:{path}"],
        input=raw,
        capture_output=True,
        timeout=900,
    )
    if done.returncode:
        raise RuntimeError(done.stderr.decode(errors="replace")[-500:])


def mono(data: np.ndarray, rate: int) -> np.ndarray:
    import soxr

    m = data.mean(axis=1) if data.ndim == 2 else data
    return m if rate == RATE else soxr.resample(m, RATE, rate).astype(np.float32)


def rms_db(data: np.ndarray) -> float:
    return float(20 * np.log10(np.sqrt(np.mean(np.square(data))) + 1e-9))


def envelope_db(m: np.ndarray, rate: int, hop: float = 0.02) -> np.ndarray:
    n = int(rate * hop)
    frames = m[: len(m) // n * n].reshape(-1, n)
    return 20 * np.log10(np.sqrt(np.mean(frames**2, axis=1)) + 1e-9)
