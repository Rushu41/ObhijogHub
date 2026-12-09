# Internal review response clocks

This prototype now supports administrator-configured response targets for Submitted reports. Each severity can have a target of 15 to 10,080 minutes. No target is seeded: an unconfigured severity has no deadline. Administrators enter a reason when changing a target; the previous and new values are stored in a change record and an audit entry is appended. A changed target applies to currently pending reports.

The API calculates `review_due_at`, `review_overdue`, and `review_escalated_at` for the reviewer queue and case detail using server time. The reviewer interface displays the deadline in Asia/Dhaka time. Reviewing a report clears the active deadline. Reopening a closed report starts a new review cycle and permits a new escalation record.

The administrator's **Check overdue reports** action runs an idempotent, server-side sweep. It records one escalation per overdue review cycle and appends a case audit entry. Administrators can see the flagged case in their reviewer queue. Reviewers may also see the flag, but only administrators can configure targets or run the sweep. No case decision, severity, citizen identity, police routing, email, or SMS is changed by the sweep.

**Operational limit:** no background scheduler or staff push notification is configured. Overdue status is computed when the queue is read, but an escalation record is created only when an administrator runs the check. The page states this explicitly. A future deployment may schedule the authenticated operation through an approved private worker, after deciding who owns that service credential and verifying retries and alert delivery. Do not claim automatic escalation or response-time compliance from this prototype.

Before using this branch with an existing database, review and run Alembic revision `f72ab56e018c` from a controlled migration job. The migration backfills existing case clocks from case creation time. Do not run it against the hosted database as part of a local demo. The release gate still needs a role-by-role manual test and a fresh remote CI run.
