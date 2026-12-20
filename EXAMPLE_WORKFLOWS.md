# Anthrix n8n Example Workflows

All four workflows below are provided as importable JSON files in `examples/`. They contain **no real API keys, workspace IDs, or private URLs** — replace placeholder values and bind your own n8n credentials after importing.

---

## Example A — Participant Onboarding (`examples/a-participant-onboarding.json`)

**Flow:** CRM Webhook Trigger → Anthrix Participant Create (reuses existing match via `externalRef`) → Anthrix Enrollment Enroll → Anthrix Invitation Create or Ensure → Send Email with invitation link.

**Key patterns demonstrated:**
- Deterministic `Idempotency-Key` derived from the CRM lead ID and campaign ID.
- Passing personalized `context` JSON to the digital human session.

---

## Example B — Session Result Handling (`examples/b-session-result-handling.json`)

**Flow:** Anthrix Trigger (`session.data_ready`) → Transform/Extract Summary & Answers → HTTP Request (Update CRM) → Notify Internal Team (Slack/Webhook).

**Key patterns demonstrated:**
- Cryptographically verified `session.data_ready` webhook delivery using Standard Webhooks signatures.
- Idempotent downstream CRM update keyed on `sessionId`.

---

## Example C — In-Call Workflow (`examples/c-in-call-workflow.json`)

**Flow:** n8n Webhook (`POST`, Production URL, Header Auth) → Look up Order Details → Format Compact Structured Result → Respond to Webhook (<15s).

**Key patterns demonstrated:**
- Proper in-call workflow setup for Anthrix digital human Capabilities (not an Action node).
- Fast structured JSON response well within Anthrix's 15-second outbound timeout.

---

## Example D — Bulk Onboarding (`examples/d-bulk-onboarding.json`)

**Flow:** Manual/Scheduled Trigger → Batch People into Enrollment Items Array → Anthrix Enrollment Bulk Enroll (`splitResults: true`) → IF `ok === true` → Route Successful Enrollments vs Per-Record Failures.

**Key patterns demonstrated:**
- Enrolling multiple participants in a single API call (up to 100 per batch) with nested `participant: { name, email, phone }`.
- Processing per-record success and failure codes cleanly without dropping partial batches.
