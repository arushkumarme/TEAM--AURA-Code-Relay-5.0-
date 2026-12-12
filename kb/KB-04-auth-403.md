# Error AUTH-403 when opening reports
> id: KB-04 | area: access | type: runbook | plans: all

## Cause
After the 11 December release, reports moved to a new permission called `reports.view`. Users whose role was created before the release do not have it yet, so they see AUTH-403.

## Fix for admins
Go to Settings → Roles, open the affected role, enable `reports.view`, and save. Users must sign out and sign in again. No support action is needed and no data is affected.

## Fix for users without admin rights
Ask your workspace admin to apply the fix above.
