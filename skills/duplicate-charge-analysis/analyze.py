"""Sandboxed analysis: find duplicate captures in a billing event log.

Usage: python analyze.py events.json   (prints JSON to stdout)
Runs with no network access and no secrets in its environment.
"""
import json
import sys
from collections import defaultdict
from datetime import datetime


def main(path):
    events = json.load(open(path, encoding="utf-8"))
    charges = [e for e in events if e["type"] == "charge.succeeded"]
    by_invoice = defaultdict(list)
    for e in charges:
        by_invoice[e["invoice_id"]].append(e)

    findings = []
    for inv, evs in by_invoice.items():
        if len(evs) < 2:
            continue
        evs.sort(key=lambda e: e["ts"])
        first, second = evs[0], evs[1]
        gap_h = (datetime.fromisoformat(second["ts"]) - datetime.fromisoformat(first["ts"])).total_seconds() / 3600
        checks = {
            "same_invoice": first["invoice_id"] == second["invoice_id"],
            "both_succeeded": first["status"] == second["status"] == "succeeded",
            "same_amount": abs(first["amount"] - second["amount"]) < 0.005,
            "within_24h": gap_h <= 24,
        }
        findings.append({
            "invoice_id": inv,
            "amount": second["amount"],
            "first_charge": first["gateway_ref"],
            "duplicate_charge": second["gateway_ref"],
            "gap_minutes": round(gap_h * 60, 1),
            "checks": checks,
            "verified": all(checks.values()),
        })

    print(json.dumps({
        "rows_scanned": len(events),
        "charge_events": len(charges),
        "invoices_scanned": len(by_invoice),
        "duplicates": findings,
    }))


if __name__ == "__main__":
    main(sys.argv[1])
