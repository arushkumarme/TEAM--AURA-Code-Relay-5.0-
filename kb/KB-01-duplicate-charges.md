# Duplicate charges on an invoice
> id: KB-01 | area: billing | type: article | plans: all

## When this happens
A duplicate charge happens when the payment gateway times out, our billing service retries the capture, and the original capture also settles. Both charges reference the same invoice ID. The customer sees two identical card transactions in the same billing period.

## How to verify
Confirm that two `charge.succeeded` events exist for the same `invoice_id`, with the same amount, both with status `succeeded`, within a short time window. Never refund on the customer's word alone: the billing system is the source of truth.

## Resolution
Refund exactly one of the two charges, for the exact captured amount, using the later charge's gateway reference. Refunds are irreversible money movements and follow the Refund Policy (KB-02). Tell the customer the refund takes 5 to 10 business days to appear on the card statement.

## Side effects
The risk engine may place an automatic billing hold on the workspace after a duplicate capture. See KB-03 to restore access once the duplicate is confirmed.
