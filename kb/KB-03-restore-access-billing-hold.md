# Restore access after a billing hold
> id: KB-03 | area: access | type: runbook | plans: Starter, Business, Enterprise

## Symptoms
All users in a workspace are redirected to the billing page or see "Workspace suspended". The workspace `access_state` is `suspended` with a `billing_hold` reason.

## Checks
Confirm the account is in good standing, no fraud flag is set, and the hold was applied automatically (risk engine), not by a person on the Trust & Safety team.

## Steps
Lift the hold with `restore_access(workspace_id)`. This is reversible: the hold can be re-applied at any time. Seats and data are untouched by a hold, so no data is lost. Ask an admin to refresh the browser; access returns within one minute.

## Enterprise
For Enterprise workspaces, any account change requires an approval from the account's CSM.
