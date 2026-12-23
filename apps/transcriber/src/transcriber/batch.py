"""Transcribes a list of local audio files, one after another. Run it again to go on.

    uv run python -m transcriber.batch songs.json audio/ drafts/ [--language ru]

songs.json is a list of {slug, rank, title, artist, id: YouTube id}. Song <slug>-<rank> is read from
audio/<slug>-<rank>.* and written to drafts/<slug>-<rank>/. A finished folder is skipped, a
song without audio is left for the next run. Every song
runs in its own process, so neither a crash nor a leak of one song reaches the next.
"""

from __future__ import annotations

import argparse
import json
import logging
import shutil
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

TIMEOUT = 40 * 60


def main() -> None:
    p = argparse.ArgumentParser(prog="transcriber.batch", description=__doc__)
    p.add_argument("songs", type=Path)
    p.add_argument("audio", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--language")
    p.add_argument("--again", action="store_true", help="redo the finished songs too")
    p.add_argument("--reuse", action="store_true", help="with --again: keep the separated stems")
    p.add_argument("--one", type=int, help=argparse.SUPPRESS)
    args = p.parse_args()
    songs = json.loads(args.songs.read_text())
    if args.one is not None:
        return _one(songs[args.one], args)
    args.out.mkdir(parents=True, exist_ok=True)
    log = args.out / "batch.log"
    failed, missing = [], []
    for i, song in enumerate(songs):
        name = _name(song)
        if (args.out / name / "draft.json").exists() and not args.again:
            continue
        if not _audio(song, args.audio):
            missing.append(name)
            continue
        began = time.monotonic()
        status = _run(i, args, args.out / f".{name}.log")
        took = time.monotonic() - began
        if status != "ok":
            failed.append(name)
        line = f"{datetime.now(UTC).astimezone():%H:%M} {name} {status} {took:.0f} s"
        print(line, flush=True)
        with log.open("a") as f:
            f.write(line + "\n")
    done = len(songs) - len(failed) - len(missing)
    print(f"{done} of {len(songs)} done. Failed: {failed}. No audio yet: {missing}", flush=True)
    sys.exit(1 if failed else 0)


def _name(song: dict) -> str:
    return f"{song['slug']}-{song['rank']}"


def _audio(song: dict, folder: Path) -> Path | None:
    found = sorted(folder.glob(f"{_name(song)}.*"))
    return next((f for f in found if f.suffix not in (".part", ".json", ".ytdl")), None)


def _run(i: int, args, log: Path) -> str:
    command = [sys.executable, "-W", "ignore", "-m", "transcriber.batch"]
    command += [args.songs, args.audio, args.out, "--one", str(i)]
    if args.reuse:
        command += ["--reuse"]
    if args.language:
        command += ["--language", args.language]
    with log.open("w") as f:
        try:
            code = subprocess.run(command, stdout=f, stderr=f, timeout=TIMEOUT).returncode
        except subprocess.TimeoutExpired:
            return "timeout"
    return "ok" if code == 0 else f"failed, see {log.name}"


def _one(song: dict, args) -> None:
    from . import pipeline

    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    logging.getLogger("transcriber").setLevel(logging.INFO)
    name = _name(song)
    source = _audio(song, args.audio)
    if not source:
        sys.exit(f"No audio for {name} in {args.audio}")
    work = args.out / f".{name}"
    shutil.rmtree(work, ignore_errors=True)
    stems = args.out / name / "stems"
    pipeline.transcribe(
        source,
        work,
        song["title"],
        song["artist"],
        args.language,
        youtube=song.get("id"),
        stems=stems if args.reuse and stems.is_dir() else None,
    )
    # The folder appears complete or not at all.
    shutil.rmtree(args.out / name, ignore_errors=True)
    work.rename(args.out / name)


if __name__ == "__main__":
    main()
