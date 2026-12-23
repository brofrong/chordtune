"""Whisper on the vocal stem: MLX on Apple silicon, CTranslate2 (faster-whisper) elsewhere."""

from __future__ import annotations

import logging
import platform

import numpy as np

from .. import config

log = logging.getLogger(__name__)
RATE = 16000
MLX = {"large-v3-turbo": "mlx-community/whisper-large-v3-turbo"}
CT2 = {"large-v3-turbo": "deepdml/faster-whisper-large-v3-turbo-ct2"}


def use_mlx() -> bool:
    if config.device() != "mps":
        return False
    return platform.system() == "Darwin" and platform.machine() == "arm64"


def _local(repo: str) -> str:
    from huggingface_hub import snapshot_download

    path = config.MODELS / "whisper" / repo.split("/")[-1]
    if not (path / "config.json").exists():
        snapshot_download(repo, local_dir=path)
    return str(path)


def transcribe(
    mono16: np.ndarray, chunks: list[tuple[float, float]], language: str | None = None
) -> tuple[list[dict], str]:
    """Segments [{start, end, text, no_speech, logprob, compression, words}] and the language.

    `chunks` are the sung passages in seconds, at most 30 s each. Whisper sees one at a time, so it
    neither invents text in instrumental parts nor drifts over them.
    """
    parts = [(a, mono16[int(a * RATE) : int(b * RATE)].astype(np.float32)) for a, b in chunks]
    if not parts:
        return [], language or ""
    engine = _Mlx() if use_mlx() else _Ct2()
    if not language:
        longest = _longest([x for _, x in parts], 5)
        try:
            language = _vote([engine.languages(x) for x in longest])
        except RuntimeError as e:
            if isinstance(engine, _Ct2):
                raise
            log.warning("GPU speech recognition failed, going on with the CPU: %s", str(e)[:200])
            engine = _Ct2()
            language = _vote([engine.languages(x) for x in longest])
    out = []
    for offset, x in parts:
        try:
            found = engine.run(x, language)
        except RuntimeError as e:
            # macOS kills GPU work that holds up the screen. Slower on the CPU, but it finishes.
            if isinstance(engine, _Ct2):
                raise
            log.warning("GPU speech recognition failed, going on with the CPU: %s", str(e)[:200])
            engine = _Ct2()
            found = engine.run(x, language)
        for s in found:
            s["start"] += offset
            s["end"] += offset
            for w in s["words"]:
                w["start"] += offset
                w["end"] += offset
            out.append(s)
    return out, language


def aligner(mono16: np.ndarray, language: str):
    """align(start, end, text) -> [{start, end, text, p}]: when each word of a known text is sung."""
    engine = _Mlx() if use_mlx() else _Ct2()

    def align(start: float, end: float, text: str) -> list[dict]:
        nonlocal engine
        x = mono16[int(start * RATE) : int(min(end, start + 30) * RATE)].astype(np.float32)
        try:
            found = engine.align(x, text, language)
        except RuntimeError as e:
            if isinstance(engine, _Ct2):
                raise
            log.warning("GPU alignment failed, going on with the CPU: %s", str(e)[:200])
            engine = _Ct2()
            found = engine.align(x, text, language)
        return [{**w, "start": w["start"] + start, "end": w["end"] + start} for w in found]

    return align


def _longest(parts: list[np.ndarray], n: int) -> list[np.ndarray]:
    return sorted(parts, key=len, reverse=True)[:n]


def _vote(found: list[dict[str, float]]) -> str:
    total: dict[str, float] = {}
    for probs in found:
        for lang, p in probs.items():
            total[lang] = total.get(lang, 0) + p
    return max(total, key=total.get)


_OPTIONS = {
    "word_timestamps": True,
    "condition_on_previous_text": False,
    "hallucination_silence_threshold": 2.0,
}


class _Mlx:
    def __init__(self):
        import mlx.core as mx
        from mlx_whisper.transcribe import ModelHolder

        self.path = _local(MLX[config.WHISPER])
        self.model = ModelHolder.get_model(self.path, mx.float16)

    def languages(self, x: np.ndarray) -> dict[str, float]:
        import mlx.core as mx
        from mlx_whisper.audio import N_FRAMES, N_SAMPLES, log_mel_spectrogram, pad_or_trim

        mel = log_mel_spectrogram(x, n_mels=self.model.dims.n_mels, padding=N_SAMPLES)
        _, probs = self.model.detect_language(
            pad_or_trim(mel, N_FRAMES, axis=-2).astype(mx.float16)
        )
        return probs

    def align(self, x: np.ndarray, text: str, language: str) -> list[dict]:
        import mlx.core as mx
        from mlx_whisper.audio import N_FRAMES, N_SAMPLES, log_mel_spectrogram, pad_or_trim
        from mlx_whisper.timing import find_alignment
        from mlx_whisper.tokenizer import get_tokenizer

        model = self.model
        tokenizer = get_tokenizer(
            model.is_multilingual,
            num_languages=model.num_languages,
            language=language,
            task="transcribe",
        )
        mel = log_mel_spectrogram(x, n_mels=model.dims.n_mels, padding=N_SAMPLES)
        mel = pad_or_trim(mel, N_FRAMES, axis=-2).astype(mx.float16)
        found = find_alignment(
            model, tokenizer, tokenizer.encode(" " + text)[:440], mel, len(x) // 160
        )
        return [
            {"start": float(w.start), "end": float(w.end), "text": w.word, "p": w.probability}
            for w in found
        ]

    def run(self, x: np.ndarray, language: str) -> list[dict]:
        import mlx_whisper

        out = mlx_whisper.transcribe(
            x, path_or_hf_repo=self.path, language=language, verbose=None, **_OPTIONS
        )
        return [
            {
                "start": s["start"],
                "end": s["end"],
                "text": s["text"],
                "no_speech": s["no_speech_prob"],
                "logprob": s["avg_logprob"],
                "compression": s["compression_ratio"],
                "words": [
                    {"start": w["start"], "end": w["end"], "text": w["word"], "p": w["probability"]}
                    for w in s.get("words", [])
                ],
            }
            for s in out["segments"]
        ]


class _Ct2:
    def __init__(self):
        from faster_whisper import WhisperModel

        path = _local(CT2[config.WHISPER])
        if config.device() == "cuda":
            try:
                self.model = WhisperModel(path, device="cuda", compute_type="float16")
                return
            except (RuntimeError, ValueError) as e:  # its CUDA libraries are not PyTorch's
                log.warning("Speech recognition cannot use the GPU: %s", str(e)[:200])
        self.model = WhisperModel(path, device="cpu", compute_type="int8")

    def languages(self, x: np.ndarray) -> dict[str, float]:
        return dict(self.model.detect_language(x)[2])

    def align(self, x: np.ndarray, text: str, language: str) -> list[dict]:
        from faster_whisper.audio import pad_or_trim
        from faster_whisper.tokenizer import Tokenizer

        model = self.model
        tokenizer = Tokenizer(
            model.hf_tokenizer,
            model.model.is_multilingual,
            task="transcribe",
            language=language,
        )
        encoded = model.encode(pad_or_trim(model.feature_extractor(x)))
        tokens = tokenizer.encode(" " + text)[:440]
        found = model.find_alignment(tokenizer, [tokens], encoded, len(x) // 160)[0]
        return [
            {
                "start": float(w["start"]),
                "end": float(w["end"]),
                "text": w["word"],
                "p": float(w["probability"]),
            }
            for w in found
        ]

    def run(self, x: np.ndarray, language: str) -> list[dict]:
        found, _ = self.model.transcribe(x, language=language, beam_size=5, **_OPTIONS)
        return [
            {
                "start": s.start,
                "end": s.end,
                "text": s.text,
                "no_speech": s.no_speech_prob,
                "logprob": s.avg_logprob,
                "compression": s.compression_ratio,
                "words": [
                    {"start": w.start, "end": w.end, "text": w.word, "p": w.probability}
                    for w in s.words or []
                ],
            }
            for s in found
        ]
