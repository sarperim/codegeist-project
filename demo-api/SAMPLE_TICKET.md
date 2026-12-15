# Sample Jira Ticket (`PROJ-12`) for Before/After Demo

- **Issue Key:** `PROJ-12`
- **Summary:** `Add webhook endpoint to process subscription cancellation events`
- **Labels:** `webhook`, `subscriptions`, `billing`
- **Description:**
  > Implement a handler that receives billing provider subscription cancellation webhook events, updates the subscription record in PostgreSQL, and records the cancellation for finance & compliance reporting. Return appropriate HTTP errors on invalid payloads.
