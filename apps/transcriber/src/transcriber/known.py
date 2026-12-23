"""Published lyrics from lrclib.net, fitted to what was really sung.

The words come from the database, the times from the recording: Whisper's own transcript finds the
place of every line, line times from the database steady it where Whisper misheard, and a forced
alignment then times each word.
"""

from __future__ import annotations

import itertools
import json
import logging
import re
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from difflib import SequenceMatcher

import numpy as np

from .models import LyricLine, Word

log = logging.getLogger("transcriber")
API = "https://lrclib.net/api/search"
AGENT = "Mozilla/5.0 (compatible; lyrics-lookup/1.0)"
_STAMP = re.compile(r"\[(\d+):(\d+(?:\.\d+)?)\]")


@dataclass
class Text:
    """One published version. `times` are line starts in seconds, `blocks` the stanza of a line."""

    lines: list[str]
    times: list[float] | None
    blocks: list[int]
    duration: float
    ident: int = 0


@dataclass
class Fit:
    lines: list[LyricLine]
    blocks: list[int] = field(default_factory=list)


def plain(text: str) -> str:
    return re.sub(r"[\W_]+", " ", text.lower().replace("ё", "е")).strip()


def _alike(a: str, b: str) -> float:
    # Editions differ in what stands in brackets: (Live), [remastered].
    a, b = (plain(re.sub(r"[(\[].*?[)\]]", " ", x)) for x in (a, b))
    return SequenceMatcher(None, a, b).ratio() if a and b else 0.0


def search(artist: str, title: str, duration: float) -> list[Text]:
    """Candidates, best first. An unreachable service means no candidates, not an error."""
    found = choose(_ask(track_name=title, artist_name=artist), artist, title, duration)
    # Some bands are filed under a transliteration: then the title and the length must do.
    return found or choose(_ask(track_name=title), None, title, duration)


def _ask(**query: str) -> list[dict]:
    url = f"{API}?{urllib.parse.urlencode(query)}"
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(request, timeout=15) as r:
                return json.loads(r.read(5_000_000))
        except (OSError, ValueError) as e:
            log.warning("lrclib is not available (attempt %d): %s", attempt + 1, type(e).__name__)
    return []


def choose(found: list[dict], artist: str | None, title: str, duration: float) -> list[Text]:
    texts = []
    for x in found:
        if artist is None:
            same = abs(float(x.get("duration") or 0) - duration) <= 3
        else:
            same = _alike(x.get("artistName") or "", artist) >= 0.6
        if not same or _alike(x.get("trackName") or "", title) <= 0.8 or x.get("instrumental"):
            continue
        text = read(x.get("syncedLyrics"), x.get("plainLyrics"))
        if text:
            text.duration, text.ident = float(x.get("duration") or 0), int(x.get("id") or 0)
            texts.append(text)
    # Line times are of use only for the same recording.
    texts.sort(
        key=lambda t: (
            not (t.times and abs(t.duration - duration) <= 3),
            abs(t.duration - duration),
        )
    )
    return texts[:3]


def read(synced: str | None, unsynced: str | None) -> Text | None:
    timed, stanza, blocks = [], 0, []
    for row in (synced or "").splitlines():
        stamps = [int(m) * 60 + float(s) for m, s in _STAMP.findall(row)]
        words = _tidy(_STAMP.sub("", row))
        if stamps and words:
            timed += [(t, words, stanza) for t in stamps]
        elif not words:
            stanza += 1
    timed.sort(key=lambda x: x[0])
    rows, stanza = [], 0
    for row in (unsynced or "").splitlines():
        words = _tidy(row)
        if words:
            rows.append(words)
            blocks.append(stanza)
        else:
            stanza += 1
    if timed:
        lines = [x[1] for x in timed]
        same = [plain(x) for x in lines] == [plain(x) for x in rows]
        return Text(lines, [x[0] for x in timed], blocks if same else [x[2] for x in timed], 0)
    return Text(rows, None, blocks, 0) if rows else None


def _tidy(row: str) -> str:
    """Without section headings and marks such as [Припев:], (x2), ♪."""
    row = re.sub(r"\[[^\]]*\]|♪|\((?:x|х|\d)\s*[\dxх]*\)", " ", row, flags=re.IGNORECASE)
    row = re.sub(
        r"^\s*(припев|куплет|chorus|verse|bridge)[\s\d]*:?\s*$", "", row, flags=re.IGNORECASE
    )
    return re.sub(r"\s+", " ", row).strip() if re.search(r"\w", row) else ""


def match(known: list[str], heard: list[str]) -> list[tuple[int, int]]:
    """Pairs of equal or alike words in the same order (global alignment)."""
    n, m = len(known), len(heard)
    if not n or not m:
        return []
    cache: dict[tuple[str, str], float] = {}

    def alike(a: str, b: str) -> float:
        if a == b:
            return 2.0 if len(a) > 2 else 1.2
        if (a, b) not in cache:
            r = SequenceMatcher(None, a, b).ratio() if min(len(a), len(b)) > 2 else 0
            cache[a, b] = 1.0 if r > 0.6 else -1.0
        return cache[a, b]

    score = np.zeros((n + 1, m + 1))
    move = np.zeros((n + 1, m + 1), dtype=np.int8)
    gap = -0.3
    score[:, 0], score[0, :] = gap * np.arange(n + 1), gap * np.arange(m + 1)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            options = (
                score[i - 1, j - 1] + alike(known[i - 1], heard[j - 1]),
                score[i - 1, j] + gap,
                score[i, j - 1] + gap,
            )
            k = int(np.argmax(options))
            score[i, j], move[i, j] = options[k], k
    pairs, i, j = [], n, m
    while i and j:
        if move[i, j] == 0:
            if alike(known[i - 1], heard[j - 1]) > 0:
                pairs.append((i - 1, j - 1))
            i, j = i - 1, j - 1
        elif move[i, j] == 1:
            i -= 1
        else:
            j -= 1
    return pairs[::-1]


def _shift(text: Text, first: dict[int, float], voiced: np.ndarray, hop: float, close: bool):
    """Seconds between the database's line times and this recording, None if they do not fit."""
    if not text.times:
        return None
    delta = np.array([t - text.times[i] for i, t in first.items()])
    if len(delta) >= 4:
        middle = float(np.median(delta))
        if np.mean(np.abs(delta - middle) < 1.0) >= 0.6:
            return middle
    if not close:
        return None
    # Hardly a word was recognised: compare with where the voice comes in.
    best, value = None, 0.35
    times = np.array(text.times)
    for shift in np.arange(-3, 3.01, 0.1):
        at = ((times + shift) / hop).astype(int)
        at = at[(at > 25) & (at < len(voiced) - 25)]
        if len(at) < 4:
            continue
        v = np.mean([voiced[i : i + 25].mean() - voiced[i - 20 : i].mean() for i in at])
        if v > value:
            best, value = float(shift), v
    return best


def fit(
    text: Text,
    heard: list[dict],
    voiced: np.ndarray,
    hop: float,
    duration: float,
    chunks: list[tuple[float, float]],
    align: Callable[[float, float, str], list[dict]],
) -> Fit | None:
    """The published lines at their times in this recording, or None when it is another text.

    `chunks` are the sung passages in seconds. `heard` are Whisper's words [{start, end, text}]; `align(start, end, text)` times the words of a
    text in a part of the recording.
    """
    words = [(i, w) for i, line in enumerate(text.lines) for w in line.split() if plain(w)]
    spoken = [w for w in heard if plain(w["text"])]
    pairs = match([plain(w) for _, w in words], [plain(w["text"]) for w in spoken])
    share = len(pairs) / max(len(words), 1)
    opening = {}
    for k, (i, _) in enumerate(words):
        opening.setdefault(i, k)
    at = {k: float(spoken[j]["start"]) for k, j in pairs}
    first = {i: at[k] for i, k in opening.items() if k in at}
    shift = _shift(text, first, voiced, hop, abs(text.duration - duration) <= 3)
    log.info("lrclib %d: %.0f%% of the words heard, shift %s", text.ident, 100 * share, shift)
    if share < (0.2 if shift is not None else 0.45):
        return None

    # Where each line starts: by Whisper's words, else by the database, else between its neighbours.
    n = len(text.lines)
    of = [[k for k, (j, _) in enumerate(words) if j == i] for i in range(n)]
    starts = np.full(n, np.nan)
    for i in range(n):
        mine = [k for k in of[i] if k in at]
        anchor = text.times[i] + shift if shift is not None else None
        if mine and len(mine) >= 0.3 * len(of[i]):
            starts[i] = at[mine[0]] - 0.3 * (mine[0] - opening[i])
        # Stamps are set by hand and now and then wrong by seconds: they do not overrule a line
        # that was heard well.
        sure = len(mine) >= max(3, 0.6 * len(of[i]))
        if anchor is not None and not sure and not abs(starts[i] - anchor) < 2.5:
            starts[i] = anchor
        if i and not np.isnan(starts[i]) and starts[i] <= np.nanmax([-1.0, *starts[:i]]):
            starts[i] = np.nan
    keep = [
        i
        for i in range(n)
        if not np.isnan(starts[i])
        and starts[i] < duration - 0.3
        and voiced[int(max(starts[i] - 0.5, 0) / hop) : int((starts[i] + 2.5) / hop)].any()
    ]
    keep = _fill(starts, keep, voiced, hop)
    if len(keep) < 2:
        return None

    # The words of every sung passage are aligned to that passage.
    begins = np.array([a for a, _ in chunks])
    passage: dict[int, int] = {}
    last = 0
    for i in keep:
        inside = [k for k in of[i] if k in at and abs(at[k] - starts[i]) < 12]
        for k in of[i]:
            near = min(inside, key=lambda m: abs(m - k), default=None)
            t = at[near] if near is not None else starts[i] + 0.3
            last = max(last, int(np.searchsorted(begins, t + 0.05, side="right")) - 1, 0)
            passage[k] = last
    times: dict[int, tuple[float, float]] = {}
    for c, (a, b) in enumerate(chunks):
        mine = [k for k in passage if passage[k] == c]
        if not mine:
            continue
        found = share_out(
            align(a, b, " ".join(words[k][1] for k in mine)), [words[k][1] for k in mine]
        )
        for k, w in zip(mine, found, strict=True):
            if "end" in w:
                times[k] = (w["start"], w["end"])
    for k, j in pairs:  # a word Whisper found by itself is timed best
        if k in passage and abs(at[k] - starts[words[k][0]]) < 12:
            times[k] = (at[k], float(spoken[j]["end"]))

    out, blocks = [], []
    for i, after in itertools.zip_longest(keep, keep[1:]):
        limit = starts[after] if after is not None else duration
        end = min(limit, starts[i] + max(6.0, 0.3 * len(text.lines[i])))
        out.append(_line(text.lines[i], of[i], words, times, starts[i], end, voiced, hop))
        blocks.append(text.blocks[i])
    order = sorted(range(len(out)), key=lambda k: out[k].start)
    out, blocks = [out[k] for k in order], [blocks[k] for k in order]
    for x, y in itertools.pairwise(out):
        for w in x.words:
            w.end = max(min(w.end, y.start), w.start + 0.02)
        x.end = x.words[-1].end
    return Fit(out, blocks)


def _fill(starts, keep: list[int], voiced, hop) -> list[int]:
    """Lines nobody heard stay only if there is sung time for them between their neighbours."""
    out = list(keep)
    for a, b in itertools.pairwise(keep):
        missing = range(a + 1, b)
        if not missing:
            continue
        room = (starts[b] - starts[a]) / (len(missing) + 1)
        sung = voiced[int(starts[a] / hop) : int(starts[b] / hop)].mean()
        if 1.0 < room < 9 and sung > 0.4:
            for k, i in enumerate(missing, 1):
                starts[i] = starts[a] + k * room
                out.append(i)
    return sorted(out)


def share_out(pieces: list[dict], words: list[str]) -> list[dict]:
    """Aligned pieces (punctuation apart, words split anyhow) back to the given words, by letters."""
    out = [{"text": w} for w in words]
    k, used = 0, 0
    for p in pieces:
        letters = len(p["text"].replace(" ", ""))
        while letters > 0 and k < len(out):
            w = out[k]
            take = min(letters, len(w["text"]) - used)
            if used == 0:
                w["start"] = p["start"]
            # A comma after the word is timed into the pause; the word ended before it.
            if re.search(r"\w", p["text"]) or "end" not in w:
                w["end"] = p["end"]
            used, letters = used + take, letters - take
            if used >= len(w["text"]):
                k, used = k + 1, 0
    return out


def _line(text, mine, words, times, start, end, voiced, hop) -> LyricLine:
    tokens = [words[k][1] for k in mine]
    sizes = np.array([len(w) + 1.5 for w in tokens], dtype=float)
    # By default the words share the line by length.
    edges = np.concatenate([[0], np.cumsum(sizes)]) * min(0.11, (end - start) / sizes.sum()) + start
    known = [times.get(k) for k in mine]
    known = [t if t and start - 1.5 < t[0] < end + 1 else None for t in known]
    at = np.array([t[0] if t else np.nan for t in known])
    if np.isnan(at).all():
        at = edges[:-1].copy()
    fixed = np.flatnonzero(~np.isnan(at))
    fixed = [k for j, k in enumerate(fixed) if j == 0 or at[k] >= at[fixed[:j]].max()]
    offset = np.interp(np.arange(len(at)), fixed, at[fixed] - edges[:-1][fixed])
    begins = np.maximum.accumulate(edges[:-1] + offset)
    # A word does not begin in silence.
    for k, t in enumerate(begins):
        limit = begins[k + 1] - 0.05 if k + 1 < len(begins) else end
        i, j = int(t / hop), max(int(limit / hop), int((t + 0.8) / hop))
        ahead = np.flatnonzero(voiced[i:j])
        if len(ahead) and ahead[0] and (i + ahead[0]) * hop < limit:
            begins[k] = (i + ahead[0]) * hop
    out = []
    for k, t in enumerate(begins):
        stop = known[k][1] if known[k] and k in fixed else t + 0.09 * sizes[k]
        if k + 1 < len(begins):
            stop = min(stop, begins[k + 1])
        out.append(
            Word(start=round(float(t), 3), end=round(float(max(stop, t + 0.02)), 3), text=tokens[k])
        )
    return LyricLine(start=out[0].start, end=out[-1].end, text=text, words=out)


def merge(fitted: Fit, heard: list[LyricLine]) -> Fit:
    """Adds what was sung outside the published text, such as a last chorus it leaves out."""
    rows = list(zip(fitted.lines, fitted.blocks))
    for x in heard:
        clear = all(x.end < y.start - 1 or x.start > y.end + 1.5 for y in fitted.lines)
        if not clear or len(x.words) < 2:
            continue
        twin = max(fitted.lines, key=lambda y: _alike(y.text, x.text))
        if _alike(twin.text, x.text) > 0.6:
            rows.append((x, -1))
    rows.sort(key=lambda r: r[0].start)
    return Fit([r[0] for r in rows], [r[1] for r in rows])
