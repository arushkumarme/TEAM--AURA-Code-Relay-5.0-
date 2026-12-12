"""Knowledge base: heading-aligned chunks of kb/*.md, ranked with BM25."""
from __future__ import annotations

import re
from functools import lru_cache

from rank_bm25 import BM25Okapi

from .config import KB_DIR

_tok = re.compile(r"[a-z0-9\-]+")


def tokenize(s: str) -> list[str]:
    return _tok.findall(s.lower())


@lru_cache(maxsize=1)
def index():
    chunks = []
    for p in sorted(KB_DIR.glob("*.md")):
        text = p.read_text(encoding="utf-8")
        title = text.splitlines()[0].lstrip("# ").strip()
        meta = dict(re.findall(r"(\w+): ([^|\n]+)", text.splitlines()[1]))
        doc_id = meta.get("id", p.stem[:5]).strip()
        parts = re.split(r"\n## ", text)
        for i, part in enumerate(parts[1:], start=1):
            head, _, body = part.partition("\n")
            chunks.append({
                "chunk_id": f"{doc_id}#{i}", "doc_id": doc_id, "title": title,
                "path": f"{meta.get('area', '').strip().title()} > {title} > {head.strip()}",
                "area": meta.get("area", "").strip(), "type": meta.get("type", "").strip(),
                "text": body.strip(),
            })
    bm = BM25Okapi([tokenize(c["path"] + " " + c["text"]) for c in chunks])
    return chunks, bm


def search(query: str, k: int = 4, area: str | None = None) -> list[dict]:
    chunks, bm = index()
    scores = bm.get_scores(tokenize(query))
    ranked = sorted(zip(scores, chunks), key=lambda t: -t[0])
    out = []
    for s, ch in ranked:
        if area and ch["area"] not in (area, "policy"):
            continue
        if s <= 0:
            continue
        out.append({**ch, "score": round(float(s), 2)})
        if len(out) >= k:
            break
    return out


def policy_article_for(category: str) -> list[dict]:
    """Always pull the governing policy so the resolver never answers money questions without it."""
    chunks, _ = index()
    want = {"billing": "KB-02", "security": "KB-06", "access": "KB-03", "account_change": "KB-07"}.get(category, "KB-11")
    return [{**c, "score": 99.0} for c in chunks if c["doc_id"] == want][:4]
