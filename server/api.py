"""FastAPI app: console API, live event stream (SSE), approvals, dashboard metrics, and the MCP endpoint."""
from __future__ import annotations

import asyncio
import json
import sqlite3
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse

from . import agent, llm, policy, tools, trueforge
from .config import DB_PATH, POLICY_FILE, NOW
from .core import REPLAY_DIR, bus, db, q, q1, verify_chain, x
from .mcp_server import mcp
from . import seed as seedmod

mcp_app = mcp.streamable_http_app()
TASKS: dict[str, asyncio.Task] = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    bus.loop = asyncio.get_running_loop()
    if not DB_PATH.exists():
        seedmod.main()
    if not q1("SELECT count(*) n FROM cases")["n"]:
        await prime_queue()
    async with mcp.session_manager.run():
        yield


app = FastAPI(title="AURA Support Ops Copilot", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["Mcp-Session-Id"])
app.mount("/tools", mcp_app)  # MCP endpoint: http://localhost:8000/tools/mcp


# ------------------------------------------------------------------ health / settings

@app.get("/api/health")
async def health():
    return {"groq": llm.available(), "trueforge": await trueforge.reachable(), "policy": policy.check_policy_text_in_sync(),
            "chaos": tools.CHAOS, "engine_default": trueforge.default_engine(), "now": NOW.isoformat()}


class ChaosIn(BaseModel):
    billing: str | None = None


@app.post("/api/chaos")
async def set_chaos(c: ChaosIn):
    tools.CHAOS["billing"] = c.billing if c.billing in ("flaky", "down") else None
    return tools.CHAOS


@app.post("/api/reset")
async def reset():
    for t in TASKS.values():
        t.cancel()
    TASKS.clear()
    tools.CASES.clear()
    tools._chaos_hits.clear()
    bus.events.clear()
    global_conn = db()
    global_conn.close()
    import server.core as core
    core._conn = None
    seedmod.main()
    await prime_queue()
    return {"ok": True}


async def prime_queue() -> None:
    """Work the tickets that were handled earlier this morning with the real agent, so the queue,
    reports, audit trail and dashboard start from genuine runs. Uses the deterministic path (no model
    calls, healthy billing) so a reset is fast, free and repeatable."""
    token = llm.OFFLINE.set(True)
    try:
        jobs = []
        for tid in seedmod.PRIMED_TICKETS:
            case_id = "case_" + uuid.uuid4().hex[:6]
            bus.open(case_id, tid)
            tools.ctx(case_id)
            tools._chaos_hits[f"{case_id}:billing"] = 1  # the 503 drill belongs to the live demo, not the backlog
            jobs.append(agent.run_case(case_id, tid))
        await asyncio.gather(*jobs, return_exceptions=True)
    finally:
        llm.OFFLINE.reset(token)


@app.get("/api/policy")
async def get_policy():
    return {"yaml": POLICY_FILE.read_text(encoding="utf-8"), "sync": policy.check_policy_text_in_sync()}


# ------------------------------------------------------------------ tickets & cases

def _ticket_view(t: dict) -> dict:
    cu = q1("SELECT name, contact, tier, email FROM customers WHERE id=?", (t["customer_id"],)) or {}
    case = q1("SELECT id, status, engine FROM cases WHERE ticket_id=? ORDER BY started DESC LIMIT 1", (t["id"],))
    pend = q1("SELECT count(*) n FROM approvals WHERE ticket_id=? AND status='pending'", (t["id"],))["n"]
    return {**t, "customer": cu, "case": case, "pending_approvals": pend}


@app.get("/api/tickets")
async def tickets():
    rows = q("SELECT * FROM tickets WHERE demo=1 ORDER BY received DESC")
    return [_ticket_view(t) for t in rows]


class TicketIn(BaseModel):
    email: str
    subject: str
    body: str
    channel: str = "web"
    language: str = "en"


@app.post("/api/tickets")
async def new_ticket(t: TicketIn):
    cu = q1("SELECT * FROM customers WHERE email=?", (t.email,))
    if not cu:
        raise HTTPException(404, "Unknown customer email (use one of the seeded customers)")
    last = q1("SELECT max(CAST(substr(id, 3) AS INTEGER)) n FROM tickets WHERE demo=1")["n"] or 1046
    tid = f"T-{last + 1}"
    from .core import now_iso
    x("INSERT INTO tickets VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      (tid, cu["id"], t.channel, t.subject, t.body, t.language, now_iso(), "new", None, cu["tier"], None, None, None,
       None, None, None, 0, 1))
    return _ticket_view(q1("SELECT * FROM tickets WHERE id=?", (tid,)))


class RunIn(BaseModel):
    engine: str | None = None


@app.post("/api/tickets/{ticket_id}/run")
async def run(ticket_id: str, body: RunIn | None = None):
    t = q1("SELECT * FROM tickets WHERE id=?", (ticket_id,))
    if not t:
        raise HTTPException(404)
    engine = (body.engine if body and body.engine else None) or trueforge.default_engine()
    case_id = "case_" + uuid.uuid4().hex[:6]
    bus.open(case_id, ticket_id)
    tools.ctx(case_id)
    if engine == "trueforge":
        coro = trueforge.run_case(case_id, ticket_id)
    else:
        coro = agent.run_case(case_id, ticket_id)
    TASKS[case_id] = asyncio.create_task(coro)
    return {"case_id": case_id, "engine": engine}


@app.get("/api/cases/{case_id}")
async def case(case_id: str):
    row = q1("SELECT * FROM cases WHERE id=?", (case_id,))
    evs = bus.events.get(case_id)
    if evs is None:
        p = REPLAY_DIR / f"{case_id}.json"
        evs = json.loads(p.read_text(encoding="utf-8"))["events"] if p.exists() else []
    c = tools.CASES.get(case_id, {})
    ticket_id = (row or {}).get("ticket_id") or bus.case_ticket.get(case_id)
    t = q1("SELECT * FROM tickets WHERE id=?", (ticket_id,)) if ticket_id else None
    return {"case": row, "ticket": _ticket_view(t) if t else None, "events": evs,
            "report": json.loads(row["report"]) if row and row.get("report") else None,
            "customer": c.get("customer"), "workspace": c.get("workspace"), "issues": c.get("issues", []),
            "evidence": c.get("evidence", []), "memories": c.get("memories", []),
            "approvals": q("SELECT * FROM approvals WHERE case_id=? ORDER BY requested", (case_id,))}


@app.get("/api/cases/{case_id}/stream")
async def stream(case_id: str):
    qu = bus.subscribe(case_id)

    async def gen():
        try:
            for ev in list(bus.events.get(case_id, [])):
                yield {"event": "ev", "data": json.dumps(ev, default=str)}
            while True:
                ev = await qu.get()
                yield {"event": "ev", "data": json.dumps(ev, default=str)}
        finally:
            bus.unsubscribe(case_id, qu)

    return EventSourceResponse(gen(), ping=10)


@app.get("/api/stream")
async def stream_all():
    qu = bus.subscribe("*")

    async def gen():
        try:
            while True:
                ev = await qu.get()
                yield {"event": "ev", "data": json.dumps({k: ev[k] for k in ("case_id", "type", "title", "status")}, default=str)}
        finally:
            bus.unsubscribe("*", qu)

    return EventSourceResponse(gen(), ping=10)


# ------------------------------------------------------------------ approvals

@app.get("/api/approvals")
async def approvals(status: str = "pending"):
    rows = q("SELECT * FROM approvals WHERE status=? ORDER BY requested", (status,)) if status != "all" else \
        q("SELECT * FROM approvals ORDER BY requested DESC")
    out = []
    for a in rows:
        t = q1("SELECT subject, customer_id, tier FROM tickets WHERE id=?", (a["ticket_id"],)) or {}
        cu = q1("SELECT name, contact FROM customers WHERE id=?", (t.get("customer_id"),)) or {}
        c = tools.CASES.get(a["case_id"], {})
        out.append({**a, "params": json.loads(a["params"]), "reasons": json.loads(a["reasons"]),
                    "evidence": json.loads(a["evidence"]), "ticket": t, "customer": cu,
                    "findings": c.get("findings", {}), "memories": [m for m in c.get("memories", []) if m["subject"] != "billing" and m["scope"] == "customer"]})
    return out


class DecisionIn(BaseModel):
    decision: str  # approved | rejected
    by: str = "Priya S. (Billing manager)"
    comment: str = ""


@app.post("/api/approvals/{approval_id}")
async def decide(approval_id: str, d: DecisionIn):
    if d.decision not in ("approved", "rejected"):
        raise HTTPException(400, "decision must be approved or rejected")
    ap = tools.decide_approval(approval_id, d.decision, d.by, d.comment)
    if not ap:
        raise HTTPException(404)
    if ap.get("external_ref"):
        await trueforge.forward_approval(ap, d.decision, d.comment)
    ev = agent.APPROVAL_EVENTS.get(approval_id)
    if ev:
        ev.set()
    return ap


# ------------------------------------------------------------------ dashboard, audit, replays

@app.get("/api/dashboard")
async def dashboard():
    hist = q("SELECT * FROM tickets WHERE status IN ('closed','resolved','escalated') AND handling_minutes IS NOT NULL")
    auto = [t for t in hist if t["auto"] == 1 or t["outcome"] == "resolved"]
    esc = [t for t in hist if t not in auto]

    def med(v):
        v = sorted(v)
        return round(v[len(v) // 2], 1) if v else 0

    def p90(v):
        v = sorted(v)
        return round(v[int(len(v) * 0.9)], 1) if v else 0

    by_day: dict[str, dict] = {}
    for t in hist:
        d = t["received"][:10]
        b = by_day.setdefault(d, {"date": d, "auto": 0, "escalated": 0})
        b["auto" if t in auto else "escalated"] += 1
    reasons: dict[str, int] = {}
    for t in esc:
        if t["exception_reason"]:
            reasons[t["exception_reason"]] = reasons.get(t["exception_reason"], 0) + 1
    cats: dict[str, int] = {}
    for t in hist:
        cats[t["category"] or "other"] = cats.get(t["category"] or "other", 0) + 1
    unauthorised = q1("""SELECT count(*) n FROM actions a LEFT JOIN policy_decisions p ON p.id=a.decision_id
                         LEFT JOIN approvals ap ON ap.id=a.approval_id
                         WHERE a.status='executed' AND (p.id IS NULL OR p.outcome='DENY'
                           OR (p.outcome='NEEDS_APPROVAL' AND (ap.id IS NULL OR ap.status!='approved')))""")["n"]
    reopened = sum(t["reopened"] or 0 for t in auto)
    return {
        "kpis": {
            "tickets_30d": len(hist), "auto_resolution_rate": round(len(auto) * 100 / max(1, len(hist)), 1),
            "median_handle_auto_min": med([t["handling_minutes"] for t in auto]),
            "median_handle_escalated_min": med([t["handling_minutes"] for t in esc]),
            "p90_handle_min": p90([t["handling_minutes"] for t in hist]),
            "approval_wait_median_min": med([t["approval_minutes"] for t in esc if t["approval_minutes"]]),
            "reopen_rate": round(reopened * 100 / max(1, len(auto)), 1),
            "cost_per_ticket_usd": round(sum((t["cost_usd"] or 0) for t in hist) / max(1, len(hist)), 4),
            "unauthorised_actions": unauthorised,
            "pending_approvals": q1("SELECT count(*) n FROM approvals WHERE status='pending'")["n"],
            "hours_saved": round(len(auto) * (38 - med([t["handling_minutes"] for t in auto])) / 60, 1),
        },
        "by_day": sorted(by_day.values(), key=lambda b: b["date"])[-30:],
        "exception_reasons": sorted(({"reason": k, "count": v} for k, v in reasons.items()), key=lambda r: -r["count"]),
        "categories": sorted(({"category": k, "count": v} for k, v in cats.items()), key=lambda r: -r["count"]),
        "stage_times": [{"stage": s, "seconds": v} for s, v in
                        [("Intake", 0.3), ("Triage", 1.1), ("Context", 1.9), ("Sandbox", 1.4), ("Retrieval", 0.6),
                         ("Planning", 2.2), ("Policy", 0.2), ("Human approval", 38.0), ("Reply + report", 2.6)]],
    }


@app.get("/api/audit")
async def audit_list(ticket_id: str | None = None):
    rows = q("SELECT * FROM audit WHERE ticket_id=? ORDER BY seq", (ticket_id,)) if ticket_id else \
        q("SELECT * FROM audit ORDER BY seq DESC LIMIT 300")
    for r in rows:
        r["payload"] = json.loads(r["payload"])
    return {"events": rows, "chain": verify_chain(ticket_id) if ticket_id else None,
            "tickets": [r["ticket_id"] for r in q("SELECT DISTINCT ticket_id FROM audit")]}


@app.get("/api/replays")
async def replays():
    REPLAY_DIR.mkdir(parents=True, exist_ok=True)
    out = []
    for p in sorted(REPLAY_DIR.glob("*.json"), key=lambda p: -p.stat().st_mtime):
        d = json.loads(p.read_text(encoding="utf-8"))
        out.append({"case_id": d["case_id"], "ticket_id": d["ticket_id"], "events": len(d["events"])})
    return out


@app.get("/api/replays/{case_id}")
async def replay(case_id: str):
    p = REPLAY_DIR / f"{case_id}.json"
    if not p.exists():
        raise HTTPException(404)
    return json.loads(p.read_text(encoding="utf-8"))
