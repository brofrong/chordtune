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


def stanzas(lyrics: list[LyricLine], blocks: list[int]) -> list[tuple[int, int, bool]]:
    """(first line, last line, is the chorus) of each stanza of the published text."""
    runs = [list(g) for _, g in itertools.groupby(range(len(blocks)), blocks.__getitem__)]

    def text(run: list[int]) -> str:
        return " ".join(lyrics[i].text for i in run)

    # Some editions print a verse and its chorus as one stanza: cut it where the refrain begins.
    found = refrains(lyrics)
    cut: list[list[int]] = []
    for r in runs:
        if len(r) > 12:  # printed without a break between verse and chorus
            edges = {x for a, b in found for x in (a, b + 1) if r[0] < x <= r[-1]}
            points = [r[0], *sorted(edges), r[-1] + 1]
            cut += [list(range(a, b)) for a, b in itertools.pairwise(points)]
            continue
        whole = any(
            q is not r and _same(text(q), text(r)) and _same(text(q[:2]), text(r[:2])) for q in runs
        )
        at = next((a for a, b in found if r[0] + 1 < a < r[-1] <= b), None)
        cut += [r] if whole or at is None else [list(range(r[0], at)), list(range(at, r[-1] + 1))]
    runs = cut
    texts = [text(r) for r in runs]
    groups: list[list[int]] = []
    for k, words in enumerate(texts):
        for g in groups:
            if _same(texts[g[0]], words):
                g.append(k)
                break
        else:
            groups.append([k])
    again = [g for g in groups if len(g) > 1]
    if not again:
        return [(r[0], r[-1], False) for r in runs]
    # The chorus is what comes back most often. Of several, a verse sung twice comes first.
    main = max(again, key=lambda g: (len(g), g[0]))
    chorus = set(main)
    for g in again:  # a chorus printed as two stanzas
        if all({k - 1, k + 1} & set(main) for k in g):
            chorus.update(g)
    return [(r[0], r[-1], k in chorus) for k, r in enumerate(runs)]


def _same(a: str, b: str) -> bool:
    return SequenceMatcher(None, _plain(a), _plain(b), autojunk=False).ratio() > 0.6


def _openings(start: float, starts: np.ndarray) -> list[int]:
    """The bar where a phrase sung from `start` begins: words often come before the bar line."""
    i = max(int(np.searchsorted(starts, start, side="right") - 1), 0)
    into = (start - starts[i]) / _bar(starts)
    if into < 0.3 or i + 1 >= len(starts):
        return [i]
    return [i + 1] if into > 0.6 else [i, i + 1]


def refrains(lyrics: list[LyricLine]) -> list[tuple[int, int]]:
    """Runs of lines (first, last) whose words come back elsewhere in the song."""
    n = len(lyrics)
    texts = [_plain(x.text) for x in lyrics]
    twins = np.zeros(n, dtype=bool)
    for i in range(n):
        for j in range(n):
            # Two lines at a time: a single short line repeats by chance.
            if abs(lyrics[i].start - lyrics[j].start) < 15:
                continue
            # With the line after it, or before it for the last line of a refrain.
            for back in (0, 1):
                if min(i, j) < back:
                    continue
                pair = tuple(" ".join(texts[k - back : k - back + 2]) for k in (i, j))
                if text_similarity(*pair) > 0.7 and text_similarity(texts[i], pair[1]) > 0.7:
                    twins[i] = True
    runs: list[list[int]] = []
    for i in np.flatnonzero(twins):
        close = runs and i - runs[-1][1] <= 2
        if close and lyrics[i].start - lyrics[runs[-1][1]].end < 9:
            runs[-1][1] = int(i)
        else:
            runs.append([int(i), int(i)])
    return [(a, b) for a, b in runs if b > a and lyrics[b].end - lyrics[a].start > 6]


def forced_cuts(
    lyrics: list[LyricLine], bars, grid: Grid, blocks: list[int] | None = None
) -> dict[int, float]:
    """Bars at which a refrain starts or the text after it does, with a bonus for cutting there."""
    starts = np.array([float(grid.to_time(a)) for a, _ in bars])
    out: dict[int, float] = {}
    if blocks:
        for a, _, chorus in stanzas(lyrics, blocks):
            for bar in _openings(lyrics[a].start, starts):
                out[bar] = 2.5 if chorus else 1.5
        return out
    for a, b in refrains(lyrics):
        # Words often come in just before the bar line.
        first = int(np.searchsorted(starts, lyrics[a].start + 0.35 * _bar(starts)) - 1)
        out[max(first, 0)] = 2.5
        if b + 1 < len(lyrics):
            after = int(np.searchsorted(starts, lyrics[b + 1].start + 0.35 * _bar(starts)) - 1)
            if after > first + 1:
                out[after] = max(out.get(after, 0), 1.0)
    return out


def _bar(starts: np.ndarray) -> float:
    return float(np.median(np.diff(starts))) if len(starts) > 1 else 2.0


def boundaries(
    chroma: np.ndarray,
    levels: np.ndarray,
    sung: np.ndarray,
    bonus: dict[int, float] | None = None,
    phrase: int = 4,
):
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
        gain = novelty[end] / scale + (bonus or {}).get(end, 0) if end < n else 1.0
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
    blocks: list[int] | None = None,
) -> list[Section]:
    known: set[int] = set()
    if blocks:
        for a, b, chorus in stanzas(lyrics, blocks):
            known.update(id(x) for x in lyrics[a : b + 1] if chorus)
    edges = [*cuts, len(bars)]
    parts = []
    for a, b in itertools.pairwise(edges):
        t0, t1 = (float(x) for x in grid.to_time([bars[a][0], bars[b - 1][1]]))
        early = 0.55 * _bar(np.array([float(grid.to_time(x)) for x, _ in bars]))
        inside = [x for x in lyrics if t0 - early <= x.start < t1 - early]
        words = sum(len(x.words) for x in inside)
        sung = sum(min(x.end, t1) - max(x.start, t0) for x in inside) / max(t1 - t0, 0.1)
        parts.append(
            {
                "a": a,
                "b": b,
                "t0": t0,
                "t1": t1,
                "text": " ".join(x.text for x in inside),
                "chorus": sum(len(x.words) for x in inside if id(x) in known) > words / 2,
                "sung": sung > 0.12 and len(inside) > 0,
                "loud": float(loud[a:b].mean()),
            }
        )
    # A bar or two without words between sung parts ends the part before it.
    joined: list[dict] = []
    for i, p in enumerate(parts):
        short = not p["sung"] and p["b"] - p["a"] <= 2
        if short and joined and joined[-1]["sung"] and any(q["sung"] for q in parts[i:]):
            joined[-1].update(b=p["b"], t1=p["t1"])
        else:
            joined.append(p)
    parts = joined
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
    if known:
        chorus = [p for p in vocal if p["chorus"]]
    elif repeated:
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
    blocks: list[int] | None = None,
) -> list[Section]:
    bars, chroma, levels = bar_features(grid, chords, loudness, hop)
    if len(bars) < 4:
        return []
    sung = np.zeros(len(bars))
    for i, (a, b) in enumerate(bars):
        t0, t1 = grid.to_time([a, b])
        sung[i] = any(x.start < t1 - 0.3 and x.end > t0 + 0.3 for x in lyrics)
    loud = levels.mean(axis=1) if levels.size else np.zeros(len(bars))
    cuts = boundaries(chroma, levels, sung, forced_cuts(lyrics, bars, grid, blocks))
    return label(cuts, bars, chroma, levels, grid, lyrics, loud, blocks)
