import json
import subprocess
import threading
import time

import pytest
from fastapi.testclient import TestClient

from transcriber import audio, config, download, server
from transcriber.jobs import Cancelled, JobFailed, Queue

from .test_midi import make

DRAFT = {"version": 1, "title": "x"}
SOUND = bytes(range(256)) * 8


def succeed(folder, job, report, cancel):
    report("separate", 0.5)
    (folder / "out" / "stems").mkdir(parents=True)
    (folder / "out" / "draft.json").write_text(json.dumps(DRAFT))
    (folder / "out" / "stems" / "guitar.m4a").write_bytes(SOUND)


def wait(client, ident, *status):
    for _ in range(200):
        got = client.get(f"/jobs/{ident}").json()
        if got["status"] in status:
            return got
        time.sleep(0.02)
    raise AssertionError(got)


@pytest.fixture
def serve(tmp_path):
    opened = []

    def start(run=succeed, token=None, limit=50):
        client = TestClient(server.create_app(Queue(tmp_path / "jobs", run, limit), token))
        client.__enter__()
        opened.append(client)
        return client

    yield start
    for c in opened:
        c.__exit__(None, None, None)


@pytest.fixture
def song(tmp_path):
    return make(tmp_path / "a.mid").read_bytes()


def test_upload_to_result(serve, song, tmp_path):
    c = serve()
    made = c.post("/jobs", files={"file": ("песня.mid", song)}, data={"title": " Моя  песня "})
    assert made.status_code == 202
    ident = made.json()["id"]
    done = wait(c, ident, "done")
    assert done["draft"] == DRAFT
    assert done["progress"] == 1
    assert not (tmp_path / "jobs" / ident / "input").exists()
    assert not (tmp_path / "jobs" / ident / "tmp").exists()

    whole = c.get(f"/jobs/{ident}/stems/guitar")
    assert whole.content == SOUND
    part = c.get(f"/jobs/{ident}/stems/guitar.m4a", headers={"Range": "bytes=10-19"})
    assert part.status_code == 206
    assert part.content == SOUND[10:20]
    assert part.headers["content-range"] == f"bytes 10-19/{len(SOUND)}"
    assert c.get(f"/jobs/{ident}/stems/piano").status_code == 404
    assert c.get(f"/jobs/{ident}/stems/..%2F..%2Fjob.json").status_code == 404

    assert c.delete(f"/jobs/{ident}").status_code == 204
    assert c.get(f"/jobs/{ident}").status_code == 404
    assert not (tmp_path / "jobs" / ident).exists()


@pytest.mark.parametrize(
    "url",
    [
        "http://localhost:4000/watch?v=dQw4w9WgXcQ",
        "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
        "https://evil.example/?u=youtube.com",
        "https://user@www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com:8080/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/redirect?q=http://10.0.0.1",
        "file:///etc/passwd",
        "https://youtu.be/--exec=rm",
        "ytsearch:abc",
        "",
    ],
)
def test_only_youtube_videos_are_accepted(serve, tmp_path, url):
    c = serve()
    assert c.post("/jobs", json={"url": url}).status_code == 422
    assert not any((tmp_path / "jobs").iterdir())


@pytest.mark.parametrize(
    "url",
    [
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1&t=3",
        "https://youtu.be/dQw4w9WgXcQ?si=abc",
        "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://m.youtube.com/shorts/dQw4w9WgXcQ",
    ],
)
def test_links_are_reduced_to_the_video(serve, url):
    seen = {}

    def run(folder, job, report, cancel):
        seen.update(job)
        succeed(folder, job, report, cancel)

    c = serve(run)
    wait(c, c.post("/jobs", json={"url": url}).json()["id"], "done")
    assert seen["url"] == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"


def test_bad_uploads(serve, song, tmp_path, monkeypatch):
    c = serve()
    assert c.post("/jobs", files={"file": ("a.mp3", b"not audio at all")}).status_code == 422
    assert c.post("/jobs", files={"other": ("a.mid", song)}).status_code == 422
    assert c.post("/jobs", content=b"abc").status_code == 415
    assert c.post("/jobs", json=["x"]).status_code == 422
    bad = {"files": {"file": ("a.mid", song)}, "data": {"language": "../ru"}}
    assert c.post("/jobs", **bad).status_code == 422
    monkeypatch.setattr(config, "MAX_SECONDS", 5)
    assert c.post("/jobs", files={"file": ("a.mid", song)}).status_code == 422
    monkeypatch.setattr(config, "MAX_BYTES", 1000)
    big = {"file": ("a.mid", song + bytes(200_000))}
    assert c.post("/jobs", files=big).status_code == 413
    assert not any((tmp_path / "jobs").iterdir())


def test_size_limit_holds_without_content_length(serve, monkeypatch, tmp_path):
    monkeypatch.setattr(config, "MAX_BYTES", 1000)
    head = b'--b\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\n'

    def body():
        yield head
        for _ in range(50):
            yield bytes(10_000)
        yield b"\r\n--b--\r\n"

    kind = {"content-type": "multipart/form-data; boundary=b"}
    assert serve().post("/jobs", content=body(), headers=kind).status_code == 413
    assert not any((tmp_path / "jobs").iterdir())


def test_token(serve, song):
    c = serve(token="secret")
    assert c.get("/health").status_code == 200
    for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": "secret"}):
        assert c.post("/jobs", json={"url": "x"}, headers=headers).status_code == 401
        assert c.get("/jobs/abc", headers=headers).status_code == 401
    good = {"Authorization": "Bearer secret"}
    assert c.post("/jobs", files={"file": ("a.mid", song)}, headers=good).status_code == 202


def test_web_pages_cannot_use_the_service(serve, song):
    got = serve().post(
        "/jobs", files={"file": ("a.mid", song)}, headers={"Origin": "https://evil.example"}
    )
    assert got.status_code == 403


def test_failures_are_reported(serve, song):
    def run(folder, job, report, cancel):
        raise JobFailed("Видео недоступно") if job["title"] else RuntimeError("secret path /x")

    c = serve(run)
    one = c.post("/jobs", files={"file": ("a.mid", song)}, data={"title": "t"}).json()["id"]
    two = c.post("/jobs", files={"file": ("a.mid", song)}).json()["id"]
    assert wait(c, one, "failed")["error"] == "Видео недоступно"
    assert "secret" not in wait(c, two, "failed")["error"]


def test_a_playlist_cannot_read_other_files(tmp_path):
    other = tmp_path / "other.ts"
    make_tone = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=440:d=2", "-c:a", "aac"]
    subprocess.run([*make_tone, str(other)], check=True)
    assert audio.probe(other)["duration"] > 1
    # The extension makes a new ffmpeg read it as one; the older ones look at the contents alone.
    crafted = tmp_path / "input.m3u8"
    crafted.write_text(
        f"#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\nfile://{other}\n#EXT-X-ENDLIST\n"
    )
    with pytest.raises(audio.AudioError):
        audio.probe(crafted)
    with pytest.raises(audio.AudioError):
        audio.decode(crafted, tmp_path / "out.wav")


def test_the_queue_outlives_a_full_disk(serve, song, monkeypatch):
    c = serve()
    save, full = Queue._save, threading.Event()

    def no_space(self, job):
        if job["status"] == "running" and not full.is_set():
            full.set()
            raise OSError(28, "No space left on device")
        save(self, job)

    monkeypatch.setattr(Queue, "_save", no_space)
    one = c.post("/jobs", files={"file": ("a.mid", song)}).json()["id"]
    assert full.wait(5)
    two = c.post("/jobs", files={"file": ("a.mid", song)}).json()["id"]
    wait(c, two, "done")
    assert c.get(f"/jobs/{one}").json()["status"] in ("done", "failed")


def test_one_at_a_time_in_order_and_cancel(serve, song):
    gate, log = threading.Event(), []

    def run(folder, job, report, cancel):
        log.append(job["title"])
        while not gate.is_set():
            if cancel.wait(0.01):
                raise Cancelled
        succeed(folder, job, report, cancel)

    c = serve(run, limit=3)

    def post(title):
        return c.post("/jobs", files={"file": ("a.mid", song)}, data={"title": title})

    a, b, d = (post(t).json()["id"] for t in "abd")
    wait(c, a, "running")
    assert c.get(f"/jobs/{b}").json()["position"] == 1
    assert c.get(f"/jobs/{d}").json()["position"] == 2
    assert post("e").status_code == 429
    assert c.delete(f"/jobs/{a}").status_code == 204
    wait(c, b, "running")
    gate.set()
    wait(c, d, "done")
    assert log == ["a", "b", "d"]


def test_queue_survives_a_restart(tmp_path):
    started = threading.Event()

    def hang(folder, job, report, cancel):
        started.set()
        cancel.wait(10)
        raise Cancelled

    q = Queue(tmp_path, hang)
    ids = []
    for _ in range(2):
        ident, folder = q.reserve()
        (folder / "input").write_bytes(b"x")
        ids.append(q.submit(ident)["id"])
    q.start()
    assert started.wait(5)
    q.stop()
    (tmp_path / ("0" * 32)).mkdir()  # an upload cut off by the restart

    q = Queue(tmp_path, succeed)
    assert [q.get(i)["status"] for i in ids] == ["queued", "queued"]
    assert not (tmp_path / ("0" * 32)).exists()
    q.start()
    for _ in range(200):
        if all(q.get(i)["status"] == "done" for i in ids):
            break
        time.sleep(0.02)
    assert [q.get(i)["status"] for i in ids] == ["done", "done"]
    q.stop()


def test_a_job_that_kills_the_service_is_not_tried_forever(tmp_path):
    q = Queue(tmp_path, succeed)
    ident, _ = q.reserve()
    q.submit(ident)
    path = tmp_path / ident / "job.json"
    job = json.loads(path.read_text()) | {"status": "running", "attempts": 2}
    path.write_text(json.dumps(job))
    assert Queue(tmp_path, succeed).get(ident)["status"] == "failed"


def test_real_worker_process(serve, song):
    from transcriber.jobs import run_worker

    c = serve(run_worker)
    ident = c.post("/jobs", files={"file": ("Моя песня.mid", song)}).json()["id"]
    for _ in range(20):
        got = c.get(f"/jobs/{ident}").json()
        if got["status"] in ("done", "failed"):
            break
        time.sleep(0.5)
    assert got["status"] == "done", got
    assert got["draft"]["title"] == "Моя песня"
    assert c.get(f"/jobs/{ident}/preview.mid").content[:4] == b"MThd"


@pytest.mark.parametrize(
    ("title", "channel", "expected"),
    [
        ("Oasis - Wonderwall (Official Video)", "Oasis", ("Oasis", "Wonderwall")),
        ("LUMEN – «Гореть» | концерт", "Lumen", ("LUMEN", "Гореть")),
        ("КИНО || ГРУППА КРОВИ", "x", ("КИНО", "ГРУППА КРОВИ")),
        ("Zombie (Remastered 2020)", "The Cranberries - Topic", ("The Cranberries", "Zombie")),
        ("Гореть", "Lumen", ("Lumen", "Гореть")),
    ],
)
def test_titles(title, channel, expected):
    assert download.split_title(title, channel) == expected
