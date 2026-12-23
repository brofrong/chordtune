"""A queue on disk, one job at a time. Every job is a folder:

<id>/job.json   state, rewritten atomically
<id>/input      the upload, removed when the job ends
<id>/out/       draft.json, preview.mid, source.m4a, stems/
<id>/tmp/       scratch space of the worker, removed when the job ends
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Callable
from pathlib import Path

log = logging.getLogger("transcriber")
_ID = re.compile(r"^[0-9a-f]{32}$")
MARK = "@@transcriber "
MAX_ATTEMPTS = 2
TIMEOUT = int(os.environ.get("TRANSCRIBER_JOB_TIMEOUT", "3600"))


class Cancelled(Exception):
    pass


class JobFailed(Exception):
    """Carries a message for the user."""


class QueueFull(Exception):
    pass


Report = Callable[[str, float], None]
Runner = Callable[[Path, dict, Report, threading.Event], None]


class Queue:
    def __init__(self, data: Path, run: Runner | None = None, limit: int = 50):
        self.data, self.run, self.limit = data, run or run_worker, limit
        self.lock = threading.RLock()
        self.wake = threading.Event()
        self.stopping = False
        self.current: tuple[str, threading.Event] | None = None
        self.jobs: dict[str, dict] = {}
        self.thread: threading.Thread | None = None
        data.mkdir(parents=True, exist_ok=True)
        self._load()

    def _load(self) -> None:
        for folder in self.data.iterdir():
            if not _ID.match(folder.name):
                continue
            try:
                job = json.loads((folder / "job.json").read_text())
            except (OSError, ValueError):
                shutil.rmtree(folder, ignore_errors=True)  # an upload that never became a job
                continue
            if job["status"] == "running":  # the service stopped in the middle
                shutil.rmtree(folder / "tmp", ignore_errors=True)
                if job["attempts"] >= MAX_ATTEMPTS:
                    job.update(status="failed", error="Разбор прервался, попробуйте ещё раз")
                    (folder / "input").unlink(missing_ok=True)
                else:
                    job.update(status="queued", stage=None, progress=0.0)
            self.jobs[job["id"]] = job
            self._save(job)

    def start(self) -> None:
        self.thread = threading.Thread(target=self._loop, name="transcriber-queue", daemon=True)
        self.thread.start()

    def stop(self) -> None:
        """Stops the running job; it goes back to the queue on the next start."""
        with self.lock:
            self.stopping = True
            if self.current:
                self.current[1].set()
        self.wake.set()
        if self.thread:
            self.thread.join(timeout=15)

    # Creating and reading

    def reserve(self) -> tuple[str, Path]:
        """A folder for an upload that is not a job yet."""
        with self.lock:
            waiting = sum(j["status"] in ("queued", "running") for j in self.jobs.values())
        if waiting >= self.limit:
            raise QueueFull
        ident = uuid.uuid4().hex
        folder = self.data / ident
        folder.mkdir()
        return ident, folder

    def discard(self, ident: str) -> None:
        shutil.rmtree(self.data / ident, ignore_errors=True)

    def submit(self, ident: str, **fields) -> dict:
        job = {
            "id": ident,
            "status": "queued",
            "stage": None,
            "progress": 0.0,
            "error": None,
            "created": time.time(),
            "attempts": 0,
            **fields,
        }
        with self.lock:
            self.jobs[ident] = job
            self._save(job)
        self.wake.set()
        return dict(job)

    def get(self, ident: str) -> dict | None:
        with self.lock:
            job = self.jobs.get(ident)
            return dict(job) if job else None

    def position(self, ident: str) -> int | None:
        """How many jobs run before this one."""
        with self.lock:
            job = self.jobs.get(ident)
            if not job or job["status"] != "queued":
                return None
            return sum(
                j["status"] == "running"
                or (j["status"] == "queued" and j["created"] < job["created"])
                for j in self.jobs.values()
            )

    def out(self, ident: str) -> Path:
        return self.data / ident / "out"

    def delete(self, ident: str) -> bool:
        with self.lock:
            if self.jobs.pop(ident, None) is None:
                return False
            running = self.current and self.current[0] == ident
            if running:
                self.current[1].set()  # the loop removes the folder once the worker is gone
        if not running:
            shutil.rmtree(self.data / ident, ignore_errors=True)
        return True

    # Running

    def _save(self, job: dict) -> None:
        folder = self.data / job["id"]
        temp = folder / "job.json.tmp"
        temp.write_text(json.dumps(job, ensure_ascii=False))
        temp.replace(folder / "job.json")

    def _next(self) -> tuple[dict, threading.Event] | None:
        with self.lock:
            queued = [j for j in self.jobs.values() if j["status"] == "queued"]
            if self.stopping or not queued:
                self.wake.clear()
                return None
            job = min(queued, key=lambda j: j["created"])
            job.update(status="running", stage="start", progress=0.0)
            job["attempts"] += 1
            self._save(job)
            cancel = threading.Event()
            self.current = (job["id"], cancel)
            return job, cancel

    def _loop(self) -> None:
        while not self.stopping:
            try:
                found = self._next()
                if found:
                    self._execute(*found)
            except Exception:  # a full disk, most likely: one job is lost, the queue goes on
                log.exception("The queue stumbled")
                self._drop_current()
                found = None
            if not found:
                self.wake.wait(timeout=5)

    def _drop_current(self) -> None:
        with self.lock:
            self.current = None
            for job in self.jobs.values():
                if job["status"] == "running":  # there is never more than one
                    job.update(status="failed", error="Не удалось разобрать запись")

    def _execute(self, job: dict, cancel: threading.Event) -> None:
        folder = self.data / job["id"]
        temp = folder / "tmp"

        def report(stage: str, share: float) -> None:
            with self.lock:
                job.update(stage=stage, progress=round(min(max(share, 0), 1), 3))

        result = {"status": "done", "stage": None, "progress": 1.0, "error": None}
        try:
            temp.mkdir(exist_ok=True)
            self.run(folder, dict(job), report, cancel)
            if not (folder / "out" / "draft.json").exists():
                raise RuntimeError("The worker left no draft")
        except Cancelled:
            result = None
        except JobFailed as e:
            result = {"status": "failed", "error": str(e)}
        except Exception:
            log.exception("Job %s failed", job["id"])
            result = {"status": "failed", "error": "Не удалось разобрать запись"}
        with self.lock:
            self.current = None
            gone = job["id"] not in self.jobs
            if not gone and result:
                job.update(result)
                self._save(job)
            elif not gone:  # stopped with the service: queue it again without using up a try
                job.update(status="queued", stage=None, progress=0.0)
                job["attempts"] -= 1
                self._save(job)
        shutil.rmtree(folder if gone else temp, ignore_errors=True)
        if result and not gone:
            (folder / "input").unlink(missing_ok=True)


def run_worker(folder: Path, job: dict, report: Report, cancel: threading.Event) -> None:
    """Runs `python -m transcriber.worker` and follows its progress lines."""
    env = {**os.environ, "TMPDIR": str(folder / "tmp"), "PYTHONUNBUFFERED": "1"}
    env.pop("TRANSCRIBER_TOKEN", None)
    with (folder / "worker.log").open("wb") as err:
        proc = subprocess.Popen(
            [sys.executable, "-W", "ignore", "-m", "transcriber.worker", str(folder)],
            stdout=subprocess.PIPE,
            stderr=err,
            stdin=subprocess.DEVNULL,
            env=env,
            start_new_session=True,  # so that ffmpeg goes down with it
        )
        done, late = threading.Event(), threading.Event()

        def guard() -> None:
            deadline = time.monotonic() + TIMEOUT
            while not done.wait(0.3):
                if time.monotonic() > deadline:
                    late.set()
                if cancel.is_set() or late.is_set():
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    return

        watcher = threading.Thread(target=guard, daemon=True)
        watcher.start()
        failure = None
        try:
            for raw in proc.stdout:
                line = raw.decode(errors="replace")
                if not line.startswith(MARK):
                    continue
                message = json.loads(line[len(MARK) :])
                if "error" in message:
                    failure = message["error"]
                else:
                    report(message["stage"], message["progress"])
            code = proc.wait()
        finally:
            done.set()
            watcher.join()
    if cancel.is_set():
        raise Cancelled
    if late.is_set():
        raise JobFailed("Разбор занял слишком много времени")
    if failure:
        raise JobFailed(failure)
    if code:
        tail = (folder / "worker.log").read_bytes()[-2000:].decode(errors="replace")
        raise RuntimeError(f"Worker exited with {code}: {tail}")
    (folder / "worker.log").unlink(missing_ok=True)
