"""Tools the agent may call. Shared by the direct orchestrator and the MCP server used by TrueForge.

Every tool records live events (for the console) and audit events (append-only, hash-chained).
Write tools go through `execute()`, the only path to a state change: it requires a policy decision,
and for NEEDS_APPROVAL an approved approval whose payload hash matches, plus an idempotency key.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
import uuid
from datetime import datetime, timedelta

from . import kb, policy
from .config import NOW, SKILLS_DIR
from .core import audit, bus, now_iso, q, q1, sha, x

# ------------------------------------------------------------------ case context (facts gathered so far)
CASES: dict[str, dict] = {}

# Fault injection for the demo: billing "flaky" fails the first call of each case with a 503,
# "down" fails every call (circuit opens), None is healthy.
CHAOS: dict[str, str | None] = {"billing": "flaky"}
_chaos_hits: dict[str, int] = {}


class SystemUnavailable(Exception):
    pass


def ctx(case_id: str) -> dict:
    return CASES.setdefault(case_id, {"issues": [], "findings": {}, "evidence": [], "executed": [],
                                      "pending": [], "denied": [], "tool_calls": 0, "model_calls": 0,
                                      "tokens_in": 0, "tokens_out": 0, "cost_usd": 0.0})


def _lane(tool: str) -> str:
    return {"billing_list_charges": "billing", "run_sandbox_analysis": "billing", "kb_search": "knowledge",
            "memory_recall": "memory", "memory_save": "memory", "policy_check": "policy"}.get(tool, "orchestrator")


def _call(case_id: str, tool: str, args: dict, agent: str | None = None) -> dict:
    ctx(case_id)["tool_calls"] += 1
    shown = {k: v for k, v in args.items() if k != "case_id"}
    return bus.emit(case_id, "tool_call", tool, agent=agent or _lane(tool), status="running",
                    detail=json.dumps(shown)[:160], data={"tool": tool, "args": shown})


def _done(case_id: str, tool: str, summary: str, data: dict | None = None, agent: str | None = None,
          status: str = "ok", audit_type: str | None = None) -> None:
    bus.emit(case_id, "tool_result", tool, agent=agent or _lane(tool), status=status, detail=summary,
             data={"tool": tool, **(data or {})}, audit_type=audit_type)


async def _with_retry(case_id: str, system: str, fn, agent: str):
    """Exponential backoff with jitter, 3 attempts, then the circuit opens."""
    delays = [0.6, 1.2]
    for attempt in range(1, 4):
        try:
            mode = CHAOS.get(system)
            key = f"{case_id}:{system}"
            if mode == "down" or (mode == "flaky" and _chaos_hits.get(key, 0) == 0):
                _chaos_hits[key] = _chaos_hits.get(key, 0) + 1
                await asyncio.sleep(0.5)
                raise SystemUnavailable(f"{system} API returned 503 Service Unavailable")
            return fn()
        except SystemUnavailable as e:
            if attempt == 3:
                bus.emit(case_id, "circuit_open", f"{system} circuit breaker opened", agent=agent, status="error",
                         detail=f"3 attempts failed: {e}", data={"system": system}, audit_type="fallback_used")
                raise
            bus.emit(case_id, "retry", f"{system} API failed, retrying (attempt {attempt + 1}/3)", agent=agent,
                     status="warn", detail=f"{e}. Backing off {delays[attempt - 1]}s with jitter.",
                     data={"system": system, "attempt": attempt}, audit_type="retried")
            await asyncio.sleep(delays[attempt - 1])


# ------------------------------------------------------------------ read tools

async def crm_get_customer(case_id: str, email: str = "", customer_id: str = "") -> dict:
    _call(case_id, "crm_get_customer", {"email": email, "customer_id": customer_id})
    await asyncio.sleep(0.25)
    row = q1("SELECT * FROM customers WHERE email=? OR id=?", (email, customer_id))
    if not row:
        _done(case_id, "crm_get_customer", "No customer found", status="warn")
        return {"error": "not_found"}
    age = (NOW.date() - datetime.fromisoformat(row["created"]).date()).days
    row["account_age_days"] = age
    ctx(case_id)["customer"] = row
    _done(case_id, "crm_get_customer", f"{row['name']} · {row['tier']} · {row['status'].replace('_', ' ')} · "
          f"customer for {age // 30} months", {"customer": row}, audit_type="context_fetched")
    return row


async def billing_list_charges(case_id: str, customer_id: str) -> dict:
    """Large Tool Result pattern: returns a compact summary plus a handle. Raw rows stay server-side."""
    _call(case_id, "billing_list_charges", {"customer_id": customer_id})
    try:
        rows = await _with_retry(case_id, "billing",
                                 lambda: q("SELECT * FROM billing_events WHERE customer_id=? ORDER BY ts", (customer_id,)),
                                 agent="billing")
    except SystemUnavailable:
        _done(case_id, "billing_list_charges", "Billing unavailable after 3 attempts", status="error")
        return {"error": "billing_unavailable", "circuit": "open"}
    handle = f"res://billing/{customer_id}/events"
    ctx(case_id).setdefault("handles", {})[handle] = rows
    charges = [r for r in rows if r["type"] in ("charge.succeeded", "charge.retry", "credit.issued", "refund.succeeded", "account.hold")]
    raw_bytes = len(json.dumps(rows))
    summary = {
        "handle": handle, "rows": len(rows), "columns": list(rows[0].keys()) if rows else [],
        "charge_events": sum(1 for r in rows if r["type"] == "charge.succeeded"),
        "recent_money_events": charges[-6:],
        "last_credit": next((r for r in reversed(rows) if r["type"] in ("credit.issued", "refund.succeeded")), None),
    }
    small = len(json.dumps(summary))
    ctx(case_id)["billing_summary"] = summary
    bus.emit(case_id, "context", "Large tool result kept out of context", agent="billing", status="ok",
             detail=f"{len(rows)} rows ({raw_bytes / 1024:.0f} KB) stored behind {handle}; model sees a "
                    f"{small / 1024:.1f} KB summary ({100 - small * 100 // raw_bytes}% smaller)",
             data={"raw_kb": round(raw_bytes / 1024, 1), "summary_kb": round(small / 1024, 1), "rows": len(rows), "handle": handle})
    _done(case_id, "billing_list_charges", f"{len(rows)} billing events · {summary['charge_events']} captures",
          {"summary": summary}, audit_type="context_fetched")
    return summary


async def entitlements_get_workspace(case_id: str, customer_id: str) -> dict:
    _call(case_id, "entitlements_get_workspace", {"customer_id": customer_id})
    await asyncio.sleep(0.2)
    ws = q1("SELECT * FROM workspaces WHERE customer_id=?", (customer_id,))
    ctx(case_id)["workspace"] = ws
    _done(case_id, "entitlements_get_workspace",
          f"{ws['id']} · {ws['access_state']}" + (f" · {ws['hold_reason'].split(':')[0]}" if ws["hold_reason"] else "")
          + f" · {ws['seats_active']}/{ws['seats_total']} seats", {"workspace": ws}, audit_type="context_fetched")
    return ws


async def tickets_history(case_id: str, customer_id: str) -> list[dict]:
    _call(case_id, "tickets_history", {"customer_id": customer_id})
    await asyncio.sleep(0.15)
    rows = q("SELECT * FROM history WHERE customer_id=? ORDER BY ts DESC", (customer_id,))
    ctx(case_id)["history"] = rows
    _done(case_id, "tickets_history", f"{len(rows)} prior tickets" + (f" · latest: {rows[0]['subject']}" if rows else ""),
          {"history": rows}, audit_type="context_fetched")
    return rows


async def kb_search(case_id: str, query: str, category: str = "") -> list[dict]:
    _call(case_id, "kb_search", {"query": query, "category": category}, agent="knowledge")
    await asyncio.sleep(0.2)
    area = {"billing": "billing", "access": "access", "security": "security", "product_question": "product",
            "product_error": "product", "account_change": "account"}.get(category)
    hits = kb.search(query, k=3, area=area)
    ids = {h["chunk_id"] for h in hits}
    hits += [p for p in kb.policy_article_for(category) if p["chunk_id"] not in ids]
    c = ctx(case_id)
    for h in hits:
        if h["chunk_id"] not in {e["chunk_id"] for e in c["evidence"]}:
            c["evidence"].append(h)
    _done(case_id, "kb_search", ", ".join(f"{h['chunk_id']} {h['title']}" for h in hits[:4]),
          {"hits": [{k: h[k] for k in ("chunk_id", "title", "path", "score", "text")} for h in hits]},
          agent="knowledge", audit_type="retrieved")
    return hits


async def memory_recall(case_id: str, subject: str) -> list[dict]:
    _call(case_id, "memory_recall", {"subject": subject}, agent="memory")
    await asyncio.sleep(0.15)
    rows = q("SELECT * FROM memory WHERE subject=? OR scope='global' ORDER BY ts DESC", (subject,))
    for r in rows:
        r["data"] = json.loads(r["data"] or "{}")
    ctx(case_id)["memories"] = rows
    mine = [r for r in rows if r["subject"] == subject]
    _done(case_id, "memory_recall", f"{len(mine)} memories about this customer · {len(rows) - len(mine)} global lessons",
          {"memories": rows}, agent="memory", audit_type="context_fetched")
    return rows


async def memory_save(case_id: str, subject: str, text: str, kind: str = "case_outcome", data: dict | None = None) -> dict:
    _call(case_id, "memory_save", {"subject": subject, "text": text}, agent="memory")
    mid = x("INSERT INTO memory(scope,subject,kind,text,data,ts,source_case) VALUES(?,?,?,?,?,?,?)",
            ("customer", subject, kind, text, json.dumps(data or {}), now_iso(), case_id))
    _done(case_id, "memory_save", text[:140], {"memory_id": mid}, agent="memory", audit_type="memory_saved")
    return {"saved": mid}


async def run_sandbox_analysis(case_id: str, handle: str, skill: str = "duplicate-charge-analysis") -> dict:
    """Runs the Skill's script in an isolated process: temp dir, no network creds, no secrets, timeout."""
    _call(case_id, "run_sandbox_analysis", {"handle": handle, "skill": skill}, agent="billing")
    rows = ctx(case_id).get("handles", {}).get(handle)
    if rows is None:
        _done(case_id, "run_sandbox_analysis", "Unknown handle", status="error", agent="billing")
        return {"error": "unknown_handle"}
    script = SKILLS_DIR / skill / "analyze.py"
    code = script.read_text(encoding="utf-8")
    bus.emit(case_id, "sandbox", "Sandbox: running analyze.py", agent="billing", status="running",
             detail=f"python analyze.py events.json  ({len(rows)} rows, isolated, 10s timeout)",
             data={"code": code, "skill": skill})
    with tempfile.TemporaryDirectory(prefix="aura-sbx-") as tmp:
        shutil.copy(script, os.path.join(tmp, "analyze.py"))
        with open(os.path.join(tmp, "events.json"), "w", encoding="utf-8") as f:
            json.dump(rows, f)
        env = {"PATH": os.environ.get("PATH", ""), "SYSTEMROOT": os.environ.get("SYSTEMROOT", "")}
        proc = await asyncio.to_thread(subprocess.run, [sys.executable, "-I", "analyze.py", "events.json"],
                                       cwd=tmp, env=env, capture_output=True, text=True, timeout=10)
    await asyncio.sleep(0.6)
    if proc.returncode != 0:
        _done(case_id, "run_sandbox_analysis", "Sandbox error: " + proc.stderr[-200:], status="error", agent="billing")
        return {"error": "sandbox_failed"}
    result = json.loads(proc.stdout)
    # Check the sandbox result against the system of record before anyone acts on it.
    verified = []
    for d in result["duplicates"]:
        live = [r for r in rows if r["invoice_id"] == d["invoice_id"] and r["type"] == "charge.succeeded"]
        d["cross_check"] = {"charges_in_billing": len(live),
                            "refs_exist": all(any(r["gateway_ref"] == ref for r in live) for ref in (d["first_charge"], d["duplicate_charge"]))}
        d["verified"] = d["verified"] and d["cross_check"]["refs_exist"] and len(live) >= 2
        if d["verified"]:
            verified.append(d)
    ctx(case_id)["findings"]["duplicates"] = verified
    bus.emit(case_id, "verify", "Verified sandbox result against billing records", agent="billing",
             status="ok" if verified else "warn",
             detail=(f"{verified[0]['invoice_id']}: 2 captures of ${verified[0]['amount']:.2f}, "
                     f"{verified[0]['gap_minutes']} min apart. Checks: " + ", ".join(k for k, v in verified[0]["checks"].items() if v))
             if verified else "No verified duplicate", data={"result": result}, audit_type="grounding_checked")
    _done(case_id, "run_sandbox_analysis", f"Scanned {result['rows_scanned']} rows · {len(verified)} verified duplicate(s)",
          {"result": result}, agent="billing")
    return result


# ------------------------------------------------------------------ policy

def _facts(case_id: str, action: str, params: dict) -> dict:
    c = ctx(case_id)
    cu = c.get("customer") or {}
    ws = c.get("workspace") or {}
    cats = [i["category"] for i in c["issues"]]
    category = "security" if "security" in cats else params.get("category") or (cats[0] if cats else "")
    rows = q("SELECT * FROM billing_events WHERE customer_id=? AND type IN ('credit.issued','refund.succeeded') ORDER BY ts DESC",
             (cu.get("id", ""),))
    days_since = (NOW - datetime.fromisoformat(rows[0]["ts"]).replace(tzinfo=NOW.tzinfo)).days if rows else None
    verified, amount = False, float(params.get("amount") or 0)
    if action == "issue_refund":
        for d in c["findings"].get("duplicates", []):
            if d["duplicate_charge"] == params.get("charge_ref") and abs(d["amount"] - amount) < 0.005:
                verified = True
    return {
        "category": category, "fraud_flag": bool(cu.get("fraud_flag")), "chargebacks": cu.get("chargebacks", 0),
        "account_age_days": cu.get("account_age_days", 0), "verified": verified, "amount": amount,
        "days_since_last_credit": days_since, "account_status": cu.get("status"), "tier": cu.get("tier"),
        "hold_automatic": bool(ws.get("hold_reason", "") and "risk engine" in (ws.get("hold_reason") or "") or
                               "automatic" in (ws.get("hold_reason") or "")),
        "grounded": c.get("grounded", True), "pending_promises": len([p for p in c["pending"] if p.get("status") == "pending"]),
    }


async def policy_check(case_id: str, action: str, params: dict) -> dict:
    _call(case_id, "policy_check", {"action": action, "params": params}, agent="policy")
    await asyncio.sleep(0.2)
    facts = _facts(case_id, action, params)
    dec = policy.evaluate(action, facts)
    did = "pd_" + uuid.uuid4().hex[:8]
    phash = sha([action, params])
    x("INSERT INTO policy_decisions VALUES(?,?,?,?,?,?,?,?,?,?)",
      (did, case_id, action, json.dumps(params), phash, dec["outcome"], dec["role"], json.dumps(dec["reasons"]),
       json.dumps(facts), now_iso()))
    dec.update({"decision_id": did, "payload_hash": phash, "facts": facts, "action": action, "params": params})
    st = {"ALLOW": "ok", "NEEDS_APPROVAL": "warn", "DENY": "error"}[dec["outcome"]]
    bus.emit(case_id, "policy", f"{action}: {dec['outcome'].replace('_', ' ')}" + (f" ({dec['role'].replace('_', ' ')})" if dec["role"] else ""),
             agent="policy", status=st, detail=" · ".join(dec["reasons"]), data=dec, audit_type="policy_decided")
    return dec


# ------------------------------------------------------------------ executor (the only path to writes)

def _apply(action: str, params: dict, c: dict) -> dict:
    cu = c.get("customer") or {}
    if action == "issue_refund":
        already = q1("SELECT * FROM billing_events WHERE type='refund.succeeded' AND gateway_ref=?", ("rf_" + params["charge_ref"],))
        if already:
            return {"status": "noop", "message": "Charge already refunded"}
        x("INSERT INTO billing_events VALUES(?,?,?,?,?,?,?,?,?)",
          ("evt_rf_" + uuid.uuid4().hex[:6], cu["id"], now_iso(), "refund.succeeded", params["invoice_id"],
           -float(params["amount"]), "succeeded", "rf_" + params["charge_ref"], "refund of duplicate capture"))
        return {"status": "executed", "refund_id": "rf_" + params["charge_ref"], "amount": params["amount"],
                "eta": "5-10 business days"}
    if action == "restore_access":
        ws = q1("SELECT * FROM workspaces WHERE id=?", (params["workspace_id"],))
        if ws and ws["access_state"] == "active":
            return {"status": "noop", "message": "Workspace already active"}
        x("UPDATE workspaces SET access_state='active', hold_reason=NULL, updated=? WHERE id=?", (now_iso(), params["workspace_id"]))
        return {"status": "executed", "workspace_id": params["workspace_id"], "seats_restored": ws["seats_active"] if ws else 0}
    if action == "send_reply":
        x("INSERT INTO notes(ticket_id,text,ts) VALUES(?,?,?)", (params["ticket_id"], "[REPLY SENT] " + params["text"], now_iso()))
        return {"status": "executed", "channel": params.get("channel", "email")}
    if action == "add_internal_note":
        x("INSERT INTO notes(ticket_id,text,ts) VALUES(?,?,?)", (params["ticket_id"], params["text"], now_iso()))
        return {"status": "executed"}
    if action == "schedule_followup":
        due = (NOW + timedelta(hours=int(params.get("hours", 48)))).isoformat()
        x("INSERT INTO followups(ticket_id,due,reason) VALUES(?,?,?)", (params["ticket_id"], due, params.get("reason", "")))
        return {"status": "executed", "due": due}
    if action in ("create_incident", "escalate"):
        ref = ("INC-" if action == "create_incident" else "ESC-") + uuid.uuid4().hex[:4].upper()
        return {"status": "executed", "ref": ref, "queue": params.get("queue", "Tier-2")}
    return {"status": "error", "message": "unknown action"}


async def execute(case_id: str, action: str, params: dict, decision_id: str, agent: str = "executor") -> dict:
    c = ctx(case_id)
    ticket_id = bus.case_ticket.get(case_id, "")
    phash = sha([action, params])
    dec = q1("SELECT * FROM policy_decisions WHERE id=?", (decision_id,))
    _call(case_id, action, {**params, "decision_id": decision_id}, agent=agent)
    refuse = None
    approval = None
    if not dec or dec["case_id"] != case_id:
        refuse = "no policy decision on file"
    elif dec["payload_hash"] != phash:
        refuse = "payload changed after the policy decision (hash mismatch)"
    elif dec["outcome"] == "DENY":
        refuse = "policy denied this action"
    elif dec["outcome"] == "NEEDS_APPROVAL":
        approval = q1("SELECT * FROM approvals WHERE decision_id=? ORDER BY requested DESC LIMIT 1", (decision_id,))
        if not approval or approval["status"] != "approved":
            refuse = "needs human approval: none on file"
        elif approval["payload_hash"] != phash:
            refuse = "approved payload differs from executed payload (hash mismatch)"
    if refuse:
        bus.emit(case_id, "blocked", f"Executor refused {action}", agent=agent, status="error", detail=refuse,
                 data={"action": action, "reason": refuse}, audit_type="blocked")
        return {"status": "refused", "reason": refuse}

    key = sha([ticket_id, action, params])[:24]
    prior = q1("SELECT * FROM actions WHERE idempotency_key=?", (key,))
    if prior and prior["status"] in ("executed", "noop"):
        bus.emit(case_id, "action", f"{action}: idempotent replay, nothing done twice", agent=agent, status="ok",
                 detail=f"idempotency key {key[:12]}…", data={"idempotency_key": key})
        return json.loads(prior["result"])
    await asyncio.sleep(0.4)
    result = _apply(action, params, c)
    x("INSERT OR REPLACE INTO actions(case_id,ticket_id,type,params,payload_hash,idempotency_key,decision_id,approval_id,status,result,ts)"
      " VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      (case_id, ticket_id, action, json.dumps(params), phash, key, decision_id, approval["id"] if approval else None,
       result["status"], json.dumps(result), now_iso()))
    c["executed"].append({"action": action, "params": params, "result": result,
                          "approved_by": approval["decided_by"] if approval else "policy (auto)"})
    bus.emit(case_id, "action", f"Executed {action}" if result["status"] == "executed" else f"{action}: {result.get('message', result['status'])}",
             agent=agent, status="ok", detail=f"idempotency key {key[:12]}… · " + json.dumps(result)[:120],
             data={"action": action, "params": params, "result": result, "idempotency_key": key}, audit_type="executed")
    return result


# ------------------------------------------------------------------ approvals

def create_approval(case_id: str, dec: dict, risk: str, evidence: list[str], external_ref: str = "") -> dict:
    aid = "ap_" + uuid.uuid4().hex[:8]
    ticket_id = bus.case_ticket.get(case_id, "")
    row = dict(id=aid, case_id=case_id, ticket_id=ticket_id, action=dec["action"], params=json.dumps(dec["params"]),
               payload_hash=dec["payload_hash"], decision_id=dec["decision_id"], role=dec["role"], risk=risk,
               reasons=json.dumps(dec["reasons"]), evidence=json.dumps(evidence), status="pending",
               requested=now_iso(), decided=None, decided_by=None, comment=None, external_ref=external_ref)
    x("INSERT INTO approvals VALUES(:id,:case_id,:ticket_id,:action,:params,:payload_hash,:decision_id,:role,:risk,"
      ":reasons,:evidence,:status,:requested,:decided,:decided_by,:comment,:external_ref)", row)
    ctx(case_id)["pending"].append({"approval_id": aid, "action": dec["action"], "params": dec["params"],
                                    "role": dec["role"], "status": "pending", "reasons": dec["reasons"]})
    bus.emit(case_id, "approval_required", f"Paused: {dec['action']} needs {dec['role'].replace('_', ' ')} approval",
             agent="orchestrator", status="warn", detail=" · ".join(dec["reasons"]),
             data={"approval_id": aid, **dec}, audit_type="approval_requested")
    return row


def decide_approval(approval_id: str, decision: str, by: str, comment: str = "") -> dict | None:
    ap = q1("SELECT * FROM approvals WHERE id=?", (approval_id,))
    if not ap or ap["status"] != "pending":
        return ap
    x("UPDATE approvals SET status=?, decided=?, decided_by=?, comment=? WHERE id=?",
      (decision, now_iso(), by, comment, approval_id))
    for p in ctx(ap["case_id"])["pending"]:
        if p["approval_id"] == approval_id:
            p["status"] = decision
            p["decided_by"] = by
    bus.emit(ap["case_id"], "approval_decision", f"{by} {decision} {ap['action']}", agent="human",
             status="ok" if decision == "approved" else "error", detail=comment or "",
             data={"approval_id": approval_id, "decision": decision, "by": by}, audit_type=decision)
    return q1("SELECT * FROM approvals WHERE id=?", (approval_id,))
