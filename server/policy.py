"""Deterministic policy engine. Reads policy/rules.yaml and returns ALLOW / NEEDS_APPROVAL(role) / DENY.

Facts are always fetched from systems by the caller, never taken from ticket text or model output.
"""
from __future__ import annotations

import re
from functools import lru_cache

import yaml

from .config import KB_DIR, POLICY_FILE


@lru_cache(maxsize=1)
def load() -> dict:
    return yaml.safe_load(POLICY_FILE.read_text(encoding="utf-8"))


def evaluate(action: str, facts: dict) -> dict:
    pol = load()
    env = {
        "action": action,
        "limits": pol["limits"],
        "irreversible": tuple(pol["irreversible_actions"]),
        **{k: facts.get(k) for k in (
            "category", "fraud_flag", "chargebacks", "account_age_days", "verified", "amount",
            "days_since_last_credit", "account_status", "hold_automatic", "tier", "grounded",
            "pending_promises")},
    }
    matched = []
    for rule in pol["rules"]:
        try:
            hit = bool(eval(rule["when"], {"__builtins__": {}}, env))  # trusted, versioned rule file
        except Exception:
            hit = False
        if hit:
            matched.append(rule)

    denies = [r for r in matched if r["effect"] == "deny"]
    approvals = [r for r in matched if r["effect"] == "needs_approval"]
    allows = [r for r in matched if r["effect"] == "allow"]
    prec = pol["role_precedence"]
    if denies:
        outcome, role, why = "DENY", None, denies
    elif approvals:
        role = min((r["role"] for r in approvals), key=prec.index)
        outcome, why = "NEEDS_APPROVAL", approvals
    elif allows:
        outcome, role, why = "ALLOW", None, allows
    else:
        outcome, role, why = "NEEDS_APPROVAL", "support_agent", [{"id": "DEF-99", "reason": "No rule matched: default to a human"}]
    return {
        "outcome": outcome,
        "role": role,
        "rules": [r["id"] for r in why],
        "reasons": [f"{r['id']}: {r['reason']}" for r in why],
        "irreversible": action in pol["irreversible_actions"],
        "policy_version": pol["version"],
    }


def check_policy_text_in_sync() -> dict:
    """The human-readable refund policy and the enforced limits must agree."""
    lim = load()["limits"]
    text = (KB_DIR / "KB-02-refund-policy.md").read_text(encoding="utf-8")
    amounts = {int(a.replace(",", "")) for a in re.findall(r"\$([\d,]+)", text)}
    days = {int(d) for d in re.findall(r"(\d+) days", text)}
    ok = (lim["fast_lane_refund_max"] in amounts and lim["max_ticket_refund"] in amounts
          and lim["recent_credit_window_days"] in days and lim["min_account_age_days"] in days)
    return {"in_sync": ok, "limits": lim}
