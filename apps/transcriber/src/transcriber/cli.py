"""transcribe <file|url> -o <outdir>"""

from __future__ import annotations

import argparse
import logging
import sys
import tempfile
from pathlib import Path

from . import download, pipeline
from .audio import AudioError
from .midi import MidiError


def main() -> None:
    p = argparse.ArgumentParser(prog="transcribe", description="Audio, MIDI or YouTube to draft")
    p.add_argument("source", help="audio or MIDI file, or a YouTube link")
    p.add_argument("-o", "--out", type=Path, required=True)
    p.add_argument("--title")
    p.add_argument("--artist")
    p.add_argument("--language", help="lyrics language, e.g. ru; detected when left out")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args()
    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    logging.getLogger("transcriber").setLevel(logging.INFO if args.verbose else logging.WARNING)

    def report(stage: str, share: float) -> None:
        print(f"\r{stage:<10} {share:4.0%}", end="", file=sys.stderr, flush=True)

    try:
        with tempfile.TemporaryDirectory(prefix="transcriber-") as tmp:
            source, title, artist = Path(args.source), args.title, args.artist
            youtube = None
            if args.source.startswith(("http://", "https://")):
                report("download", 0)
                got = download.fetch(args.source, Path(tmp))
                source, title = got["path"], title or got["title"]
                artist, youtube = artist or got["artist"], got["id"]
            elif not source.is_file():
                sys.exit(f"No such file: {source}")
            draft = pipeline.transcribe(
                source, args.out, title, artist, args.language, report, youtube
            )
    except (AudioError, MidiError, download.DownloadError) as e:
        sys.exit(f"\n{e}")
    print(file=sys.stderr)
    notes = {t.id: len(t.notes) for t in draft.tracks}
    print(f"{draft.artist or '?'} - {draft.title or '?'}: {draft.key}, {draft.tempo:.0f} bpm,")
    print(f"{draft.timeSignature}, {len(draft.chords)} chords, {len(draft.lyrics)} lines, {notes}")
    print(args.out / "draft.json")


if __name__ == "__main__":
    main()
