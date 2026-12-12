---
name: case-report
description: Write the final case report a support manager can act on in under 2 minutes. Use at the end of every case, resolved or escalated.
---

# Case report skill

The report is for a busy human. It must fit on one screen.

## Structure (call `finalize_case` with these fields)
- `headline`: one line, outcome first ("Refund approved and access restored for Brightline Studio").
- `outcome`: `resolved` | `awaiting_approval` | `escalated`.
- `risk`: `low` | `medium` | `high`, with a one-line reason.
- `tldr`: two sentences, no jargon.
- `done`: actions already executed, each with its evidence.
- `pending`: actions waiting for a human, with the approver role and the policy rule.
- `denied`: actions policy denied, with the rule.
- `customer_reply`: the reply that was (or will be) sent, with [KB-xx] citations.
- `next_steps`: at most three, each one an action a person can take.

## Rules
- Every number must appear in the tool results. Never invent amounts, dates or invoice IDs.
- Cite knowledge base chunks as `[KB-01#3]`.
