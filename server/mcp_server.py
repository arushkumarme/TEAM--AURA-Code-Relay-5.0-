"""`nimbus-ops` MCP server: the tools TrueForge's agent calls. Same functions as the direct engine.

Irreversible tools (issue_refund, change_plan...) are listed in the TrueForge agent spec under
`require_approval_for_tools`, so the harness pauses before calling them. The executor behind every
write tool independently re-checks the policy decision, the approval and the payload hash.
"""
from __future__ import annotations

import json

from mcp.server.mcpserver import MCPServer

from . import tools
from .core import bus, q1

mcp = MCPServer("nimbus-ops")


def _ensure(case_id: str) -> None:
    if case_id not in bus.case_ticket:
        row = q1("SELECT ticket_id FROM cases WHERE id=?", (case_id,))
        bus.open(case_id, row["ticket_id"] if row else "")


@mcp.tool()
async def record_triage(case_id: str, issues: list[dict]) -> str:
    """Register the issues found in the ticket. Each issue: {category, summary, query, urgency}.
    category is one of billing, access, product_question, product_error, account_change, security."""
    _ensure(case_id)
    tools.ctx(case_id)["issues"] = issues
    bus.emit(case_id, "subagent_done", f"{len(issues)} issue(s) found", agent="triage",
             detail=" · ".join(f"{i.get('category')}: {i.get('summary')}" for i in issues), data={"issues": issues},
             audit_type="classified")
    return "recorded"


@mcp.tool()
async def crm_get_customer(case_id: str, customer_id: str) -> dict:
    """Customer record from the CRM: tier, status, fraud flag, account age. Tier is a fact: never infer it from ticket text."""
    _ensure(case_id)
    return await tools.crm_get_customer(case_id, customer_id=customer_id)


@mcp.tool()
async def billing_list_charges(case_id: str, customer_id: str) -> dict:
    """Billing event log summary. Large result: returns a summary plus a `handle`; pass the handle to run_sandbox_analysis."""
    _ensure(case_id)
    return await tools.billing_list_charges(case_id, customer_id)


@mcp.tool()
async def entitlements_get_workspace(case_id: str, customer_id: str) -> dict:
    """Workspace access state, holds and seats."""
    _ensure(case_id)
    return await tools.entitlements_get_workspace(case_id, customer_id)


@mcp.tool()
async def tickets_history(case_id: str, customer_id: str) -> list[dict]:
    """Prior tickets for this customer."""
    _ensure(case_id)
    return await tools.tickets_history(case_id, customer_id)


@mcp.tool()
async def kb_search(case_id: str, query: str, category: str = "") -> list[dict]:
    """Search help articles, runbooks and policies. Always returns the governing policy article too. Cite chunk_ids."""
    _ensure(case_id)
    hits = await tools.kb_search(case_id, query, category)
    return [{k: h[k] for k in ("chunk_id", "path", "text", "score")} for h in hits]


@mcp.tool()
async def memory_recall(case_id: str, subject: str) -> list[dict]:
    """What earlier runs learned about this customer (subject = customer_id) plus global lessons."""
    _ensure(case_id)
    return await tools.memory_recall(case_id, subject)


@mcp.tool()
async def memory_save(case_id: str, subject: str, text: str, kind: str = "case_outcome") -> dict:
    """Save a lesson or case outcome for future runs."""
    _ensure(case_id)
    return await tools.memory_save(case_id, subject, text, kind)


@mcp.tool()
async def run_sandbox_analysis(case_id: str, handle: str, skill: str = "duplicate-charge-analysis") -> dict:
    """Run a Skill's analysis script in an isolated sandbox over a large result handle, then verify it against billing records."""
    _ensure(case_id)
    return await tools.run_sandbox_analysis(case_id, handle, skill)


@mcp.tool()
async def policy_check(case_id: str, action: str, params: dict) -> dict:
    """Ask the policy engine about a proposed action. Returns outcome ALLOW | NEEDS_APPROVAL | DENY with decision_id.
    Call before any write tool and pass the decision_id to it."""
    _ensure(case_id)
    d = await tools.policy_check(case_id, action, params)
    return {k: d[k] for k in ("outcome", "role", "reasons", "decision_id", "irreversible")}


async def _write(case_id: str, action: str, params: dict, decision_id: str) -> dict:
    _ensure(case_id)
    return await tools.execute(case_id, action, params, decision_id)


@mcp.tool()
async def issue_refund(case_id: str, invoice_id: str, amount: float, charge_ref: str, decision_id: str) -> dict:
    """IRREVERSIBLE. Refund one charge. Requires a policy decision_id and a human approval."""
    return await _write(case_id, "issue_refund", {"invoice_id": invoice_id, "amount": amount, "charge_ref": charge_ref}, decision_id)


@mcp.tool()
async def restore_access(case_id: str, workspace_id: str, decision_id: str) -> dict:
    """Reversible. Lift a billing hold on a workspace."""
    return await _write(case_id, "restore_access", {"workspace_id": workspace_id}, decision_id)


@mcp.tool()
async def send_reply(case_id: str, ticket_id: str, text: str, channel: str, decision_id: str) -> dict:
    """Send the customer reply. Must be grounded: cite [KB-xx#n] chunks and use only amounts from tool results."""
    return await _write(case_id, "send_reply", {"ticket_id": ticket_id, "text": text, "channel": channel}, decision_id)


@mcp.tool()
async def escalate(case_id: str, queue: str, reason: str, decision_id: str) -> dict:
    """Route the case to a human queue with a reason."""
    return await _write(case_id, "escalate", {"queue": queue, "reason": reason}, decision_id)


@mcp.tool()
async def create_incident(case_id: str, queue: str, severity: str, decision_id: str) -> dict:
    """Open an engineering or security incident."""
    return await _write(case_id, "create_incident", {"queue": queue, "severity": severity}, decision_id)


@mcp.tool()
async def finalize_case(case_id: str, outcome: str, headline: str, tldr: str, risk: str, customer_reply: str,
                        next_steps: list[str]) -> dict:
    """Write the final case report (case-report skill). outcome: resolved | escalated."""
    _ensure(case_id)
    from .trueforge import finalize_from_tool

    return await finalize_from_tool(case_id, dict(outcome=outcome, headline=headline, tldr=tldr, risk=risk,
                                                  customer_reply=customer_reply, next_steps=next_steps))


TOOL_NAMES = json.loads(json.dumps([
    "record_triage", "crm_get_customer", "billing_list_charges", "entitlements_get_workspace", "tickets_history",
    "kb_search", "memory_recall", "memory_save", "run_sandbox_analysis", "policy_check", "issue_refund",
    "restore_access", "send_reply", "escalate", "create_incident", "finalize_case"]))
