"""Shared plumbing: database access, the live event bus, and the hash-chained audit log."""
from __future__ import annotations

import asyncio
import hashlib
import json
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import DB_PATH, ROOT

_lock = threading.RLock()
_conn: sqlite3.Connection | None = None


def db() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(DB_PATH, check_same_thread=False, isolation_level=None)
        _conn.row_factory = sqlite3.Row
    return _conn


def q(sql: str, args: tuple = ()) -> list[dict]:
    with _lock:
        return [dict(r) for r in db().execute(sql, args).fetchall()]


def q1(sql: str, args: tuple = ()) -> dict | None:
    rows = q(sql, args)
    return rows[0] if rows else None


def x(sql: str, args: tuple = ()) -> int:
    with _lock:
        cur = db().execute(sql, args)
        return cur.lastrowid


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def sha(obj: Any) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, default=str).encode()).hexdigest()


# ---------------------------------------------------------------- audit (append-only, hash chain)

def audit(case_id: str, ticket_id: str, actor: str, typ: str, payload: dict) -> str:
    with _lock:
        prev = q1("SELECT hash FROM audit WHERE ticket_id=? ORDER BY seq DESC LIMIT 1", (ticket_id,))
        prev_hash = prev["hash"] if prev else "GENESIS"
        ts = now_iso()
        h = sha([prev_hash, case_id, ticket_id, ts, actor, typ, payload])
        x("INSERT INTO audit(case_id,ticket_id,ts,actor,type,payload,prev_hash,hash) VALUES(?,?,?,?,?,?,?,?)",
          (case_id, ticket_id, ts, actor, typ, json.dumps(payload, default=str), prev_hash, h))
        return h


def verify_chain(ticket_id: str) -> dict:
    rows = q("SELECT * FROM audit WHERE ticket_id=? ORDER BY seq", (ticket_id,))
    prev = "GENESIS"
    for r in rows:
        expect = sha([prev, r["case_id"], r["ticket_id"], r["ts"], r["actor"], r["type"], json.loads(r["payload"])])
        if r["prev_hash"] != prev or r["hash"] != expect:
            return {"ok": False, "broken_at": r["seq"], "events": len(rows)}
        prev = r["hash"]
    return {"ok": True, "events": len(rows), "head": prev[:12]}


# ---------------------------------------------------------------- live event bus (SSE + replay files)

REPLAY_DIR = ROOT / "server" / "data" / "runs"


class Bus:
    def __init__(self) -> None:
        self.events: dict[str, list[dict]] = {}
        self.waiters: dict[str, list[asyncio.Queue]] = {}
        self.case_ticket: dict[str, str] = {}
        self.loop: asyncio.AbstractEventLoop | None = None

    def open(self, case_id: str, ticket_id: str) -> None:
        self.events[case_id] = []
        self.case_ticket[case_id] = ticket_id

    def emit(self, case_id: str, type: str, title: str, *, agent: str = "orchestrator", status: str = "ok",
             detail: str = "", data: dict | None = None, audit_type: str | None = None) -> dict:
        evs = self.events.setdefault(case_id, [])
        ev = {"id": len(evs) + 1, "ts": now_iso(), "t": time.time(), "type": type, "agent": agent,
              "title": title, "detail": detail, "status": status, "data": data or {}}
        evs.append(ev)
        ticket = self.case_ticket.get(case_id, "")
        if audit_type:
            audit(case_id, ticket, agent, audit_type, {"title": title, **(data or {})})
        for qu in list(self.waiters.get(case_id, [])):
            self._put(qu, ev)
        for qu in list(self.waiters.get("*", [])):
            self._put(qu, {**ev, "case_id": case_id})
        return ev

    def _put(self, qu: asyncio.Queue, ev: dict) -> None:
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if self.loop and running is not self.loop:
            self.loop.call_soon_threadsafe(qu.put_nowait, ev)
        else:
            qu.put_nowait(ev)

    def subscribe(self, case_id: str) -> asyncio.Queue:
        qu: asyncio.Queue = asyncio.Queue()
        self.waiters.setdefault(case_id, []).append(qu)
        return qu

    def unsubscribe(self, case_id: str, qu: asyncio.Queue) -> None:
        if qu in self.waiters.get(case_id, []):
            self.waiters[case_id].remove(qu)

    def save_replay(self, case_id: str) -> Path:
        REPLAY_DIR.mkdir(parents=True, exist_ok=True)
        p = REPLAY_DIR / f"{case_id}.json"
        p.write_text(json.dumps({"case_id": case_id, "ticket_id": self.case_ticket.get(case_id),
                                 "events": self.events.get(case_id, [])}, indent=1, default=str), encoding="utf-8")
        return p


bus = Bus()
