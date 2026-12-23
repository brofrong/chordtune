"""HTTP service. Meant for the ChordTune API on the same host, not for browsers."""

from __future__ import annotations

import json
import logging
import os
import re
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException

from . import audio, config, download, midi
from .jobs import Queue, QueueFull
from .pipeline import is_midi

_LANGUAGE = re.compile(r"^[a-z]{2,3}$")
_OVERHEAD = 64 * 1024  # multipart headers and the small fields


class TooLarge(Exception):
    pass


def create_app(queue: Queue | None = None, token: str | None = config.TOKEN) -> FastAPI:
    jobs = queue or Queue(config.DATA, limit=config.MAX_QUEUE)
    origins = {x for x in os.environ.get("TRANSCRIBER_ORIGINS", "").split(",") if x}

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        jobs.start()
        yield
        await run_in_threadpool(jobs.stop)

    def guard(request: Request) -> None:
        # A web page must not reach a service on localhost through the visitor's browser.
        origin = request.headers.get("origin")
        if origin and origin not in origins:
            raise HTTPException(403, "Origin not allowed")
        if token:
            scheme, _, given = request.headers.get("authorization", "").partition(" ")
            if scheme.lower() != "bearer" or not secrets.compare_digest(
                given.encode(), token.encode()
            ):
                raise HTTPException(401, "Unauthorized", {"WWW-Authenticate": "Bearer"})

    app = FastAPI(title="ChordTune transcriber", lifespan=lifespan, docs_url=None, redoc_url=None)
    secured = [Depends(guard)]

    @app.get("/health")
    def health():
        return {"ok": True}

    @app.post("/jobs", status_code=202, dependencies=secured)
    async def create(request: Request):
        kind = request.headers.get("content-type", "").split(";")[0].strip().lower()
        if kind not in ("application/json", "multipart/form-data"):
            raise HTTPException(415, "Send multipart/form-data with a file, or JSON with a url")
        try:
            ident, folder = jobs.reserve()
        except QueueFull:
            raise HTTPException(429, "Очередь заполнена, попробуйте позже") from None
        try:
            if kind == "application/json":
                fields = _link(await _body(request, _OVERHEAD))
            else:
                fields = await _upload(request, folder)
            return {"id": jobs.submit(ident, **fields)["id"]}
        except BaseException:
            jobs.discard(ident)
            raise

    @app.get("/jobs/{ident}", dependencies=secured)
    def read(ident: str):
        job = _find(ident)
        out = {k: job[k] for k in ("id", "status", "stage", "progress", "error")}
        position = jobs.position(ident)
        if position is not None:
            out["position"] = position
        if job["status"] == "done":
            out["draft"] = json.loads((jobs.out(ident) / "draft.json").read_text())
        return JSONResponse(out, headers={"Cache-Control": "no-store"})

    @app.get("/jobs/{ident}/stems/{name}", dependencies=secured)
    def stem(ident: str, name: str):
        """A stem by id or file name; `source` is the whole recording."""
        job = _find(ident)
        key = name.removesuffix(".m4a")
        known = {"source": "source.m4a"} | {
            k: f"stems/{k}.m4a" for k in ("vocals", "guitar", "bass", "drums", "piano", "other")
        }
        path = jobs.out(ident) / known.get(key, "-")
        if job["status"] != "done" or key not in known or not path.is_file():
            raise HTTPException(404, "Not found")
        return FileResponse(path, media_type="audio/mp4")

    @app.get("/jobs/{ident}/preview.mid", dependencies=secured)
    def preview(ident: str):
        path = jobs.out(ident) / "preview.mid"
        if _find(ident)["status"] != "done" or not path.is_file():
            raise HTTPException(404, "Not found")
        return FileResponse(path, media_type="audio/midi")

    @app.delete("/jobs/{ident}", status_code=204, dependencies=secured)
    def remove(ident: str):
        if not jobs.delete(ident):
            raise HTTPException(404, "Not found")

    def _find(ident: str) -> dict:
        job = jobs.get(ident)
        if not job:
            raise HTTPException(404, "Not found")
        return job

    return app


async def _body(request: Request, limit: int) -> bytes:
    data = b""
    async for chunk in request.stream():
        data += chunk
        if len(data) > limit:
            raise HTTPException(413, "Слишком большой запрос")
    return data


def _text(value, limit: int = 200) -> str | None:
    text = " ".join(value.split())[:limit] if isinstance(value, str) else ""
    return text or None


def _common(fields: dict) -> dict:
    language = _text(fields.get("language"))
    if language and not _LANGUAGE.match(language):
        raise HTTPException(422, "Некорректный язык")
    return {
        "title": _text(fields.get("title")),
        "artist": _text(fields.get("artist")),
        "language": language,
    }


def _link(body: bytes) -> dict:
    try:
        data = json.loads(body)
    except ValueError:
        raise HTTPException(422, "Некорректный JSON") from None
    if not isinstance(data, dict) or not isinstance(data.get("url"), str):
        raise HTTPException(422, "Нужно поле url")
    try:
        video = download.video_id(data["url"])
    except download.DownloadError as e:
        raise HTTPException(422, str(e)) from None
    return {"url": f"https://www.youtube.com/watch?v={video}", **_common(data)}


async def _upload(request: Request, folder: Path) -> dict:
    limit = config.MAX_BYTES + _OVERHEAD
    too_large = HTTPException(413, f"Файл больше {config.MAX_BYTES // 1024 // 1024} МБ")
    if int(request.headers.get("content-length") or 0) > limit:
        raise too_large
    received = 0

    async def receive():
        nonlocal received
        message = await request.receive()
        received += len(message.get("body", b""))
        if received > limit:
            raise TooLarge
        return message

    try:
        async with Request(request.scope, receive).form(max_files=1, max_fields=10) as form:
            file = form.get("file")
            if not isinstance(file, UploadFile):
                raise HTTPException(422, "Нужен файл в поле file")
            path = folder / "input"
            with path.open("wb") as out:
                while block := await file.read(1 << 20):
                    await run_in_threadpool(out.write, block)
            fields = _common(dict(form)) | {"filename": _text(file.filename)}
    except TooLarge:
        raise too_large from None
    except MultiPartException:
        raise HTTPException(422, "Некорректная форма") from None
    await run_in_threadpool(_check, path)
    return fields


def _check(path: Path) -> None:
    """Refuse at once what the pipeline would refuse minutes later."""
    try:
        if is_midi(path):
            seconds = midi.read(path)["duration"]
        else:
            seconds = audio.probe(path)["duration"]
    except (audio.AudioError, midi.MidiError) as e:
        raise HTTPException(422, str(e)) from None
    if seconds > config.MAX_SECONDS:
        raise HTTPException(422, f"Запись длиннее {config.MAX_SECONDS // 60} минут")


def main() -> None:
    import uvicorn

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    local = config.HOST in ("127.0.0.1", "localhost", "::1")
    if not local and not config.TOKEN:
        raise SystemExit("Set TRANSCRIBER_TOKEN before listening on a public address")
    uvicorn.run(create_app(), host=config.HOST, port=config.PORT, server_header=False)


if __name__ == "__main__":
    main()
