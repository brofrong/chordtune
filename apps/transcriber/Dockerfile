# The transcription service for a Linux server with an NVIDIA GPU. It also runs without one.
#
# UNTESTED ON CUDA: it was written on a Mac without an NVIDIA GPU. The code picks the device by
# itself; what was never executed is the CUDA branch and this image.
#
#   docker build -t transcriber apps/transcriber            (--build-arg DEVICE=cpu: no CUDA, small)
#   docker run --gpus all -p 127.0.0.1:4100:4100 -v transcriber:/data \
#     -e TRANSCRIBER_TOKEN=... transcriber
#
# The volume keeps the models (about 3 GB, fetched at the first job) and the job queue. The host
# needs the NVIDIA driver and nvidia-container-toolkit. The PyTorch in uv.lock brings CUDA 13.

FROM python:3.11-slim-bookworm
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg git ca-certificates unzip curl \
  && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
# yt-dlp needs a JavaScript runtime for YouTube.
COPY --from=denoland/deno:bin-2.5.6 /deno /usr/local/bin/deno

WORKDIR /app
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never
COPY pyproject.toml uv.lock README.md .python-version ./
ARG DEVICE=cuda
RUN if [ "$DEVICE" = cuda ]; then \
    uv sync --frozen --no-dev --no-install-project; \
  else \
    uv venv && uv export --frozen --no-dev --no-emit-project --no-hashes \
      | grep -vE "^(nvidia-|cuda-)" > /tmp/requirements.txt \
    && uv pip install --no-cache -r /tmp/requirements.txt \
      --index https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match; \
  fi
# faster-whisper (CTranslate2) is built against CUDA 12, PyTorch above against 13.
RUN if [ "$DEVICE" = cuda ]; then uv pip install --no-cache --no-deps --target /opt/cuda12 \
    nvidia-cublas-cu12 "nvidia-cudnn-cu12==9.*"; fi
COPY src ./src
RUN uv pip install --no-cache --no-deps .

RUN useradd --create-home app && mkdir /data && chown app /data
USER app
# The port is reachable from outside the container, so the service refuses to start without a token.
ENV PATH=/app/.venv/bin:$PATH \
  LD_LIBRARY_PATH=/opt/cuda12/nvidia/cublas/lib:/opt/cuda12/nvidia/cudnn/lib \
  TRANSCRIBER_HOST=0.0.0.0 TRANSCRIBER_CACHE=/data
VOLUME /data
EXPOSE 4100
CMD ["serve"]
