"""Runs one job folder in its own process. Progress goes to stdout as marked JSON lines."""

from __future__ import annotations

import json
import logging
import sys
from pathlib import Path

from . import download, pipeline
from .audio import AudioError
from .jobs import MARK
from .midi import MidiError


def _send(**message) -> None:
    print(MARK + json.dumps(message, ensure_ascii=False), flush=True)


def main(folder: Path) -> None:
    logging.basicConfig(level=logging.WARNING, format="%(asctime)s %(message)s")
    logging.getLogger("transcriber").setLevel(logging.INFO)
    job = json.loads((folder / "job.json").read_text())
    title, artist = job.get("title"), job.get("artist")
    try:
        source = folder / "input"
        share, youtube = 0.0, None
        if job.get("url"):
            share = 0.05
            _send(stage="download", progress=0.0)
            got = download.fetch(
                job["url"], folder / "tmp", lambda x: _send(stage="download", progress=x * share)
            )
            source, title, artist = got["path"], title or got["title"], artist or got["artist"]
            youtube = got["id"]
        elif not title and job.get("filename"):
            title = Path(job["filename"]).stem or None
        pipeline.transcribe(
            source,
            folder / "out",
            title,
            artist,
            job.get("language"),
            lambda stage, x: _send(stage=stage, progress=share + (1 - share) * x),
            youtube,
        )
    except (AudioError, MidiError, download.DownloadError) as e:
        _send(error=str(e))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
