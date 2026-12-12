---
name: duplicate-charge-analysis
description: Find and verify duplicate card captures in a customer's billing event log. Use when a ticket mentions being charged twice, a double charge, or two identical transactions.
---

# Duplicate charge analysis

Billing logs are large (hundreds of rows of usage and charge events). Do **not** read the raw log into
context. Run `analyze.py` in the sandbox against the log handle returned by `billing_list_charges`.

## Steps
1. Call `billing_list_charges(case_id, customer_id)`. It returns a summary and a `handle`, not the rows.
2. Call `run_sandbox_analysis(case_id, handle, skill="duplicate-charge-analysis")`.
   The sandbox runs `analyze.py`, which groups `charge.succeeded` events by `invoice_id`.
3. Read the `verification` block in the result. Only treat a duplicate as real when **all** checks pass:
   - both charges share one `invoice_id`
   - both have status `succeeded`
   - the amounts are identical
   - the second capture happened within 24 hours of the first
4. If verification fails, do not propose a refund. Escalate with the failing check as the reason.

## Output
Return `{invoice_id, amount, refund_charge_ref, verified, checks}` to the orchestrator.
