"""From Whisper segments to lines of lyrics."""

from __future__ import annotations

import itertools
import re

import numpy as np

from .models import LyricLine, Word

# What Whisper invents in silence: subtitle credits from its training data.
_CREDITS = re.compile(
    r"субтитр|dimatorzok|редактор|корректор|продолжение следует|спасибо за (просмотр|внимание)"
    r"|подпис(ыв|ат)|amara\.org|subtitles|thanks? (you )?for watching|subscribe|transcri(bed|ption) by"
    r"|www\.|https?:",
    re.IGNORECASE,
)
_NOISE = re.compile(r"^[\W\d_]*$")
_MARK = re.compile(r"[♪♫#*\[\]]|\((музыка|music|инструментал\w*)\)", re.IGNORECASE)


def passages(
    voiced: np.ndarray, hop: float, longest: float = 28.0, pad: float = 0.25
) -> list[tuple[float, float]]:
    """Sung stretches in seconds. Breaths are bridged; long stretches split at their widest gap."""
    edges = np.flatnonzero(np.diff(np.concatenate([[0], voiced.astype(int), [0]])))
    runs = [(a * hop, b * hop) for a, b in edges.reshape(-1, 2)]
    runs = [(a, b) for a, b in runs if b - a > 0.08]
    groups: list[list[tuple[float, float]]] = []
    for r in runs:
        if groups and r[0] - groups[-1][-1][1] < 2.5:
            groups[-1].append(r)
        else:
            groups.append([r])

    def split(g):
        if g[-1][1] - g[0][0] <= longest or len(g) < 2:
            return [g]
        # A wide gap is a good place to cut, the more so near the middle.
        mid, half = (g[0][0] + g[-1][1]) / 2, (g[-1][1] - g[0][0]) / 2
        k = max(
            range(len(g) - 1),
            key=lambda i: (g[i + 1][0] - g[i][1]) * (1.3 - abs(g[i][1] - mid) / half),
        )
        return split(g[: k + 1]) + split(g[k + 1 :])

    parts = [p for g in groups for p in split(g)]
    end = len(voiced) * hop
    return [
        (max(0.0, p[0][0] - pad), min(end, p[-1][1] + pad))
        for p in parts
        if sum(b - a for a, b in p) > 0.3
    ]


def clean(segments: list[dict], voiced: np.ndarray, hop: float) -> list[dict]:
    """Keep the segments that were really sung. `voiced[i]` tells if the vocal stem sounds."""
    out: list[dict] = []
    for s in segments:
        text = _MARK.sub("", s["text"]).strip()
        words = [w for w in s.get("words", []) if not _NOISE.match(w["text"]) or w["text"].strip()]
        words = [w for w in words if not _MARK.search(w["text"])]
        if not text or _NOISE.match(text) or _CREDITS.search(text):
            continue
        lo, hi = int(s["start"] / hop), int(s["end"] / hop) + 1
        share = float(voiced[lo:hi].mean()) if hi > lo and len(voiced[lo:hi]) else 0.0
        if share < 0.15 or (s["no_speech"] > 0.8 and s["logprob"] < -0.9):
            continue
        if s["compression"] > 2.6 and _loop(text):
            words = _unloop(words)
            text = "".join(w["text"] for w in words).strip()
        same = out and _plain(out[-1]["text"]) == _plain(text)
        if same and s["end"] - s["start"] < 0.4:
            continue
        out.append({**s, "text": text, "words": words})
    return out


def _plain(text: str) -> str:
    return re.sub(r"\W+", " ", text.lower().replace("ё", "е")).strip()


def _loop(text: str) -> bool:
    words = _plain(text).split()
    return len(words) > 12 and len(set(words)) < len(words) / 4


def _unloop(words: list[dict]) -> list[dict]:
    out: list[dict] = []
    for w in words:
        if len(out) >= 4 and all(_plain(x["text"]) == _plain(w["text"]) for x in out[-4:]):
            continue
        out.append(w)
    return out


def snap(words: list[dict], onsets: np.ndarray, voiced: np.ndarray, hop: float) -> list[dict]:
    """Move word starts out of silence, forwards to where the voice comes in."""
    out = []
    for w in words:
        w = dict(w)
        i = int(w["start"] / hop)
        if 0 <= i < len(voiced) and not voiced[i]:
            ahead = np.flatnonzero(voiced[i : int(w["end"] / hop) + 1])
            if len(ahead):
                w["start"] = min((i + int(ahead[0])) * hop, w["end"] - 0.05)
        out.append(w)
    return out


def lines(segments: list[dict], max_words: int = 9, pause: float = 0.7) -> list[LyricLine]:
    """Split into singable lines: at pauses, at capital letters after a gap, at the length limit."""
    out: list[LyricLine] = []
    for s in segments:
        words = s["words"] or [{"start": s["start"], "end": s["end"], "text": s["text"]}]
        for part in _split(words, max_words, pause):
            items, last = [], 0.0
            for w in part:
                start = max(float(w["start"]), last)
                end = max(float(w["end"]), start + 0.02)
                last = start
                text = w["text"].strip()
                if text:
                    items.append(Word(start=round(start, 3), end=round(end, 3), text=text))
            if not items:
                continue
            for a, b in itertools.pairwise(items):
                a.end = min(a.end, max(b.start, a.start + 0.02))
            out.append(
                LyricLine(
                    start=items[0].start,
                    end=items[-1].end,
                    text=" ".join(w.text for w in items),
                    words=items,
                )
            )
    out.sort(key=lambda x: x.start)
    return out


def _split(words: list[dict], max_words: int, pause: float) -> list[list[dict]]:
    if len(words) < 2:
        return [words]
    gaps = [b["start"] - a["end"] for a, b in itertools.pairwise(words)]
    cut = None
    if max(gaps) >= pause:
        cut = int(np.argmax(gaps))
    elif len(words) > max_words:
        # Best place: a pause, punctuation or a capital letter, near the middle.
        def value(i: int) -> float:
            left, right = words[i]["text"].strip(), words[i + 1]["text"].strip()
            v = 3 * max(gaps[i], 0)
            v += 0.6 if left[-1:] in ",.!?;:…" else 0
            v += 0.5 if right[:1].isupper() and right not in ("I", "I'm", "I'll", "I've") else 0
            return v - 1.2 * abs((i + 1) / len(words) - 0.5)

        cut = max(range(1, len(words) - 2), key=value)
    if cut is None:
        return [words]
    return _split(words[: cut + 1], max_words, pause) + _split(words[cut + 1 :], max_words, pause)
