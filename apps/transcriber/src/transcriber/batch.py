"""Transcribes a list of local audio files, one after another. Run it again to go on.

    uv run python -m transcriber.batch songs.json audio/ drafts/ [--language ru]
        [--watch 40] [--until 05:20]

songs.json is a list of {slug, rank, title, artist, id: YouTube id}. Song <slug>-<rank> is read from
audio/<slug>-<rank>.* and written to drafts/<slug>-<rank>/. A finished folder is skipped, a
song without audio is left for the next run. With --watch it waits that many minutes for more audio.
Songs go by rank, the bands taking turns. Every song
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
from datetime import UTC, datetime, timedelta
from pathlib import Path

TIMEOUT = 40 * 60
SETTLED = 30  # seconds since the last write
MIN_FREE = 8 * 1024**3


def main() -> None:
    p = argparse.ArgumentParser(prog="transcriber.batch", description=__doc__)
    p.add_argument("songs", type=Path)
    p.add_argument("audio", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--language")
    p.add_argument("--watch", type=float, default=0, help="minutes to wait for more audio")
    p.add_argument("--until", help="HH:MM, start no song that would end later")
    p.add_argument("--again", action="store_true", help="redo the finished songs too")
    p.add_argument("--reuse", action="store_true", help="with --again: keep the separated stems")
    p.add_argument("--one", type=int, help=argparse.SUPPRESS)
    args = p.parse_args()
    songs = json.loads(args.songs.read_text())
    if args.one is not None:
        return _one(songs[args.one], args)
    args.out.mkdir(parents=True, exist_ok=True)
    bands = list(dict.fromkeys(x["slug"] for x in songs))
    todo = [
        i
        for i in sorted(
            range(len(songs)), key=lambda i: (songs[i]["rank"], bands.index(songs[i]["slug"]))
        )
        if args.again or not (args.out / _name(songs[i]) / "draft.json").exists()
    ]
    stop = _next(args.until) if args.until else None
    failed, took, idle, reason = [], [], time.monotonic(), ""
    while todo:
        expected = 60 * 7 if not took else sorted(took)[len(took) // 2]
        if stop and time.time() + expected > stop:
            reason = "out of time"
            break
        full = shutil.disk_usage(args.out).free < MIN_FREE
        ready = [i for i in todo if _audio(songs[i], args.audio)]
        if full or not ready:
            if time.monotonic() - idle > args.watch * 60:
                reason = "disk is full" if full else ""
                break
            time.sleep(15)
            continue
        i, name = ready[0], _name(songs[ready[0]])
        todo.remove(i)
        began = time.monotonic()
        status = _run(i, args, args.out / f".{name}.log")
        idle = time.monotonic()
        took.append(idle - began)
        if status != "ok":
            failed.append(name)
            shutil.rmtree(args.out / f".{name}", ignore_errors=True)
        line = f"{datetime.now(UTC).astimezone():%H:%M} {name} {status} {took[-1]:.0f} s"
        print(line, flush=True)
        with (args.out / "batch.log").open("a") as f:
            f.write(line + "\n")
    waiting = [_name(songs[i]) for i in todo if _audio(songs[i], args.audio)]
    missing = [_name(songs[i]) for i in todo if not _audio(songs[i], args.audio)]
    done = len(songs) - len(failed) - len(todo)
    print(f"{done} of {len(songs)} done. {reason}", flush=True)
    print(f"Failed: {failed}. Not started: {waiting}. No audio yet: {missing}", flush=True)
    sys.exit(1 if failed else 0)


def _next(clock: str) -> float:
    """The next time the clock shows HH:MM."""
    hour, minute = map(int, clock.split(":"))
    now = datetime.now(UTC).astimezone()
    at = now.replace(hour=hour, minute=minute, second=0)
    return (at if at > now else at + timedelta(days=1)).timestamp()


def _name(song: dict) -> str:
    return f"{song['slug']}-{song['rank']}"


def _audio(song: dict, folder: Path) -> Path | None:
    """The song's file, None while it is missing or still being written."""
    found = sorted(folder.glob(f"{_name(song)}.*"))
    if any({".part", ".temp", ".ytdl", ".tmp"} & set(f.suffixes) for f in found):
        return None
    file = next((f for f in found if f.suffix != ".json"), None)
    return file if file and time.time() - file.stat().st_mtime >= SETTLED else None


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
