"""Song sections from repetition of harmony, sound and lyrics, on bar lines."""

from __future__ import annotations

import itertools
import re
from difflib import SequenceMatcher

import numpy as np

from .grid import Grid
from .models import Chord, LyricLine, Section
from .theory import parse

LABELS = {
    "intro": "Вступление",
    "verse": "Куплет",
    "chorus": "Припев",
    "bridge": "Бридж",
    "instrumental": "Проигрыш",
    "outro": "Кода",
}


def bar_features(grid: Grid, chords: list[Chord], loudness: dict[str, np.ndarray], hop: float):
    """(bars, per-bar chord vector + stem levels) and the bar edges in beats."""
    bars = grid.bars()
    chroma = np.zeros((len(bars), 24))
    for c in chords:
        name = parse(c.chord)
        for i, (a, b) in enumerate(bars):
            share = min(b, c.endBeat) - max(a, c.startBeat)
            if share > 0:
                w = share / (b - a)
                chroma[i, name.root] += w
                for p in name.pitches:
                    chroma[i, 12 + p] += w / 2
    norm = np.linalg.norm(chroma, axis=1, keepdims=True)
    chroma = chroma / np.maximum(norm, 1e-6)
    levels = []
    for env in loudness.values():
        top = np.percentile(env, 95) if len(env) else 0
        row = []
        for a, b in bars:
            lo, hi = (int(x / hop) for x in grid.to_time([a, b]))
            part = env[lo : max(hi, lo + 1)]
            level = float(np.percentile(part, 75)) if len(part) else -90
            row.append(np.clip(1 + (level - top) / 30, 0, 1) if top > -55 else 0.0)
        levels.append(row)
    return bars, chroma, np.array(levels).T if levels else np.zeros((len(bars), 0))


def boundaries(chroma: np.ndarray, levels: np.ndarray, sung: np.ndarray, phrase: int = 4):
    """Bars where a new section starts: peaks of change, preferring 4-bar phrases."""
    n = len(chroma)
    if n < 8:
        return [0]
    x = np.concatenate([1.0 * chroma, 1.2 * levels, 0.8 * sung[:, None]], axis=1)
    novelty = np.zeros(n)
    for i in range(1, n):
        a, b = x[max(0, i - 4) : i].mean(axis=0), x[i : i + 4].mean(axis=0)
        novelty[i] = np.linalg.norm(a - b)
    scale = np.percentile(novelty[1:], 90) + 1e-6
    # Choose the cuts jointly: each cut earns its novelty, odd lengths cost.
    best = np.full(n + 1, -np.inf)
    back = np.zeros(n + 1, dtype=int)
    best[0] = 0
    for end in range(1, n + 1):
        gain = novelty[end] / scale if end < n else 1.0
        for start in range(max(0, end - 32), end):
            size = end - start
            odd = size % phrase
            cost = 0.75 + (0 if odd == 0 else 0.25 if odd == 2 else 0.45)
            if size < phrase:
                cost += 0.7 if start and end < n else 0.1
            value = best[start] + gain - cost
            if value > best[end]:
                best[end], back[end] = value, start
    cuts, i = [], n
    while i > 0:
        i = back[i]
        cuts.append(i)
    return sorted(cuts)


def _plain(text: str) -> str:
    return re.sub(r"\W+", " ", text.lower().replace("ё", "е")).strip()


def text_similarity(a: str, b: str) -> float:
    a, b = _plain(a), _plain(b)
    if min(len(a), len(b)) < 12:
        return 0.0
    match = SequenceMatcher(None, a, b, autojunk=False)
    return sum(m.size for m in match.get_matching_blocks() if m.size > 3) / min(len(a), len(b))


def label(
    cuts: list[int],
    bars: list[tuple[int, int]],
    chroma: np.ndarray,
    levels: np.ndarray,
    grid: Grid,
    lyrics: list[LyricLine],
    loud: np.ndarray,
) -> list[Section]:
    edges = [*cuts, len(bars)]
    parts = []
    for a, b in itertools.pairwise(edges):
        t0, t1 = (float(x) for x in grid.to_time([bars[a][0], bars[b - 1][1]]))
        inside = [x for x in lyrics if t0 - 0.6 <= x.start < t1 - 0.6]
        sung = sum(min(x.end, t1) - max(x.start, t0) for x in inside) / max(t1 - t0, 0.1)
        parts.append(
            {
                "a": a,
                "b": b,
                "t0": t0,
                "t1": t1,
                "text": " ".join(x.text for x in inside),
                "sung": sung > 0.12 and len(inside) > 0,
                "loud": float(loud[a:b].mean()),
            }
        )
    vocal = [p for p in parts if p["sung"]]
    # A chorus is the text that comes back; between candidates the louder one wins.
    groups: list[list[dict]] = []
    for p in vocal:
        for g in groups:
            if max(text_similarity(p["text"], q["text"]) for q in g) > 0.6:
                g.append(p)
                break
        else:
            groups.append([p])
    repeated = [g for g in groups if len(g) > 1]
    chorus: list[dict] = []
    if repeated:
        mean = np.mean([p["loud"] for p in vocal])
        chorus = max(repeated, key=lambda g: len(g) + 4 * (np.mean([p["loud"] for p in g]) - mean))
    for i, p in enumerate(parts):
        if any(p is q for q in chorus):
            p["kind"] = "chorus"
        elif p["sung"]:
            p["kind"] = "verse"
        else:
            first = not any(q["sung"] for q in parts[:i])
            final = not any(q["sung"] for q in parts[i:])
            p["kind"] = "intro" if first else "outro" if final else "instrumental"
    if not vocal:  # an instrumental: no words to tell verse from chorus
        return _by_harmony(parts, bars, chroma, grid)
    merged: list[dict] = []
    for p in parts:
        joins = merged and merged[-1]["kind"] == p["kind"] and p["kind"] != "verse"
        if joins:
            merged[-1].update(b=p["b"], t1=p["t1"])
        elif merged and p["kind"] == merged[-1]["kind"] == "verse":
            size = merged[-1]["b"] - merged[-1]["a"]
            if size + p["b"] - p["a"] <= 16:
                merged[-1].update(b=p["b"], t1=p["t1"])
            else:
                merged.append(p)
        else:
            merged.append(p)
    return _finish(merged, bars, grid)


def _by_harmony(parts, bars, chroma, grid) -> list[Section]:
    letters: list[np.ndarray] = []
    out = []
    for p in parts:
        mean = chroma[p["a"] : p["b"]].mean(axis=0)
        sims = [
            float(mean @ m / (np.linalg.norm(mean) * np.linalg.norm(m) + 1e-9)) for m in letters
        ]
        k = int(np.argmax(sims)) if sims and max(sims) > 0.95 else len(letters)
        if k == len(letters):
            letters.append(mean)
        out.append(_section(p, bars, grid, f"Часть {chr(65 + k % 26)}", None))
    return out


def _finish(parts, bars, grid) -> list[Section]:
    count: dict[str, int] = {}
    totals: dict[str, int] = {}
    for p in parts:
        totals[p["kind"]] = totals.get(p["kind"], 0) + 1
    out = []
    for p in parts:
        kind = p["kind"]
        count[kind] = count.get(kind, 0) + 1
        name = LABELS[kind]
        if kind == "verse" or (kind == "instrumental" and totals[kind] > 1):
            name += f" {count[kind]}"
        out.append(_section(p, bars, grid, name, kind))
    return out


def _section(p, bars, grid: Grid, name: str, kind) -> Section:
    a, b = bars[p["a"]][0], bars[p["b"] - 1][1]
    t0, t1 = grid.to_time([a, b])
    return Section(
        start=round(float(t0), 3),
        end=round(float(t1), 3),
        startBeat=a,
        endBeat=b,
        label=name,
        kind=kind,
    )


def build(
    grid: Grid,
    chords: list[Chord],
    lyrics: list[LyricLine],
    loudness: dict[str, np.ndarray],
    hop: float,
) -> list[Section]:
    bars, chroma, levels = bar_features(grid, chords, loudness, hop)
    if len(bars) < 4:
        return []
    sung = np.zeros(len(bars))
    for i, (a, b) in enumerate(bars):
        t0, t1 = grid.to_time([a, b])
        sung[i] = any(x.start < t1 - 0.3 and x.end > t0 + 0.3 for x in lyrics)
    loud = levels.mean(axis=1) if levels.size else np.zeros(len(bars))
    cuts = boundaries(chroma, levels, sung)
    return label(cuts, bars, chroma, levels, grid, lyrics, loud)
