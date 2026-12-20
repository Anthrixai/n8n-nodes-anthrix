# n8n-nodes-anthrix

Community nodes for integrating **Anthrix** AI digital humans with [n8n](https://n8n.io).

> **Status:** Independent community package prepared for Anthrix. Not yet published to npm or submitted to the n8n Creator Portal.

---

## What Anthrix Does

[Anthrix](https://anthrixai.com) lets organizations run live, interactive conversations with **AI digital humans** for customer onboarding, interviews, qualification, support, and surveys. Teams configure digital human agents, launch campaigns, enroll participants with personalized context, send invitation links, and receive structured post-call summaries and answers once a conversation finishes.

This package provides two n8n nodes:

1. **Anthrix (Action Node)** — Manage agents, campaigns, participants, enrollments, invitations, and finalized session results through the Anthrix External API.
2. **Anthrix Trigger (Trigger Node)** — Start an n8n workflow when Anthrix delivers a signed `session.data_ready` event after a conversation reaches finalized data readiness.

---

## Installation

Once published to npm, install in n8n via **Settings → Community Nodes → Install** and enter:

```
n8n-nodes-anthrix
```

For local development or testing from source:

```bash
npm install
npm run build
npm run lint
npm test
npm run dev
```

Requirements: **Node.js 24 or later**.

---

## Authentication

### 1. Create an Anthrix API Key

1. Sign in to your Anthrix workspace and open **Integrations**.
2. Create a new **External API Key** (it starts with `ax_live_`).
3. Select only the scopes required by your workflows (see table below).
4. Copy the key immediately — Anthrix displays it once.

Your Anthrix workspace is resolved automatically from the API key. You do not need to enter a separate Workspace ID.

### 2. Required Scopes by Operation

| Resource | Operations | Required Anthrix Scope(s) |
| --- | --- | --- |
| **Agent** | Get, Get Many | `agents:read` |
| **Campaign** | Get, Get Many | `campaigns:read` |
| **Campaign** | Create, Update, Pin Agent, Launch, Pause, Resume, Complete | `campaigns:write` |
| **Participant** | Get, Get Many | `participants:read` |
| **Participant** | Create, Update | `participants:write` |
| **Enrollment** | Enroll, Bulk Enroll | `participants:write`, `invitations:write` |
| **Invitation** | Get | `invitations:read` |
| **Invitation** | Create or Ensure, Revoke, Regenerate, Bulk Generate | `invitations:write` |
| **Session** | Get Many, Get Finalized Data | `sessions:read` |
| **Trigger** | Automatic subscription management (`GET/POST/DELETE /event-subscriptions`) | `events:manage` |

### 3. Configure n8n Credentials

1. In n8n, open **Credentials → New Credential → Anthrix API**.
2. **API Key:** Paste your `ax_live_...` key.
3. **API Base URL:** Leave as `https://anthrixai.com/api/v1/external`.
4. **Webhook Signing Secret (required for the Anthrix Trigger):** Paste the `whsec_...` Standard Webhooks signing secret (from Anthrix in Manual Mode, or one you generated in Automatic Mode). n8n stores this encrypted at rest using your instance's `N8N_ENCRYPTION_KEY`.
5. Click **Test** to verify connectivity (`GET /agents?page=1&pageSize=1`).

---

## Anthrix Action Node

### Supported Operations

- **Agent:** Get, Get Many
- **Campaign:** Create, Get, Get Many, Update, Pin Agent, Launch, Pause, Resume, Complete
- **Participant:** Create (with optional `externalRef`), Get, Get Many, Update
- **Enrollment:** Enroll (by existing `participantId` or inline nested `participant: { name, email, phone }` plus optional `context` JSON and `externalRef`), Bulk Enroll (up to 100 items with per-record status reporting)
- **Invitation:** Get, Create or Ensure, Revoke, Regenerate, Bulk Generate (up to 100 campaign participant IDs)
- **Session:** Get Many (filterable by `campaignId` and `agentId`), Get Finalized Data

### Creating Campaigns & Inviting Participants

A standard onboarding workflow follows four steps:
1. **Create or Reuse Participant** (`Participant → Create` with `externalRef` set to your CRM record ID).
2. **Enroll Participant** (`Enrollment → Enroll` into an active campaign, optionally passing personalized `context`).
3. **Retrieve Invitation** (`Invitation → Get` or `Create or Ensure`) to obtain the active invitation URL.
4. **Deliver the Link** via your email, SMS, or messaging node.

### Handling Finalized Session Data

Use **Session → Get Finalized Data** with a production `sessionId`.
- Test and guide sessions are excluded from external API reads (`404 SESSION_NOT_FOUND`).
- Active sessions or sessions still finalizing post-call capture return **HTTP 409 (`SESSION_NOT_READY`)**. Wait for the `session.data_ready` trigger or retry with backoff.

---

## Anthrix Trigger Node

The **Anthrix Trigger** listens for `session.data_ready` events from Anthrix.

### How Signed Events Are Verified

Anthrix signs every event delivery using the [Standard Webhooks](https://www.standardwebhooks.com/) protocol:
- `webhook-id`
- `webhook-timestamp`
- `webhook-signature` (`v1,<base64-hmac-sha256>`)

The Trigger node verifies every incoming request using Node.js built-in `crypto`:
1. Reads the exact raw request bytes (`req.rawBody`) — never re-serialized JSON.
2. Reads the `whsec_...` signing secret exclusively from n8n's encrypted **Anthrix API** credential.
3. Validates the HMAC-SHA256 signature with `crypto.timingSafeEqual`, supporting multiple space-delimited signatures during key rotation.
4. Enforces timestamp tolerance (default ±300 seconds) and bounded replay protection on `webhook-id`.
5. Fails closed (HTTP 401/400) if the signing secret, raw body, or headers are missing or invalid. Signing secrets are never written to workflow static data, logs, or node output.

### Activating the Trigger

Both modes need a **Webhook Signing Secret** in your encrypted **Anthrix API** credential. It must be `whsec_` followed by standard base64 of at least 24 random bytes (for example, the output of `echo "whsec_$(openssl rand -base64 32)"`).

- **Manual Mode:** Create the event destination in Anthrix (with data scope `summary` or `answers`), point it to the n8n Trigger's **Production Webhook URL**, copy the one-time `whsec_...` secret Anthrix shows into your encrypted **Anthrix API** credential, and activate the n8n workflow. The node does not create or delete the subscription.
- **Automatic Mode:** First generate a signing secret yourself and save it in the credential's **Webhook Signing Secret** field. When the workflow is activated, the node checks `GET /event-subscriptions?agentId=...` for an existing subscription pointing at this n8n webhook URL, so repeated activations do not create duplicates. If none exists, it calls `POST /event-subscriptions` with `agentId`, `url`, `dataScope`, `enabled: true` and `signingSecret` set to the secret from your credential. Anthrix stores that secret encrypted and replies with `secretSource: 'client'` instead of a one-time secret, so there is no returned secret to store anywhere. If Anthrix does not confirm `secretSource: 'client'`, the node removes the new subscription and activation fails with a clear error. If the credential has no valid signing secret, activation fails before any subscription is created. When the workflow is deactivated or deleted, the node calls `DELETE /event-subscriptions/:subscriptionId`. Only the non-secret `subscriptionId` is stored in workflow static data; the signing secret is never stored in unencrypted static data.

If a subscription for the same webhook URL already exists in Anthrix but was created with a different secret (for example, one created earlier in Manual Mode), Automatic Mode reuses it and deliveries will fail signature checks. Delete that subscription in Anthrix, then activate the workflow again.

---

## Configuring an In-Call n8n Workflow in Anthrix

An **in-call workflow** lets an Anthrix digital human call your n8n workflow during a live conversation (for example, to look up an order status or check appointment slots). This uses n8n's built-in **Webhook** node — not the Anthrix Action node.

### Setup Steps

1. In n8n, create a new workflow starting with a **Webhook** node (`POST`) and ending with a **Respond to Webhook** node.
2. Configure authentication on the Webhook node (for example, Header Auth with a shared secret header).
3. **Activate** the n8n workflow and copy its **Production URL** (never use the temporary Test URL in production).
4. In Anthrix, open **Integrations → New Connection** and configure your authentication credentials.
5. Add an **In-Call Workflow** pointing to the n8n Production URL, defining the expected input parameters.
6. Open your digital human agent in **Agent Builder → Capabilities**, attach the workflow, and configure read/write behavior and participant confirmation rules (for write actions, enable ask-first confirmation).
7. Publish the agent and test in a live conversation.

### 15-Second Timeout & Bounded Asynchronous Pattern

Anthrix enforces a **15-second maximum outbound timeout** on live in-call workflow requests.
- Keep synchronous lookups (CRM, order status, calendar availability) fast (<3–5 seconds) and return compact JSON.
- For slower tasks (PDF generation, multi-step provisioning, slow third-party APIs), use a **bounded asynchronous pattern**: immediately return a structured acknowledgement from **Respond to Webhook** (e.g., `{ "status": "queued", "referenceId": "req_123" }`) within 1–2 seconds, then complete the slow work after the response and notify the user asynchronously.

---

## Rate Limits, Pagination, Idempotency & Delivery Semantics

- **Rate Limits:** 120 requests per 60 seconds per API key. Exceeding the limit returns `429 RATE_LIMITED`. Add a Wait/retry policy on bulk loops.
- **Pagination:** List endpoints (`Agent`, `Campaign`, `Participant`, `Session`) use `page` (1-indexed) and `pageSize` (1–100). Enable **Return All** to fetch all pages automatically, or set **Limit** for bounded results.
- **Idempotency:** Mutating endpoints (`Campaign → Create`, `Participant → Create`, `Enrollment → Enroll`, `Enrollment → Bulk Enroll`, `Invitation → Create or Ensure`, `Invitation → Bulk Generate`) accept an optional `Idempotency-Key` (8–200 characters). Always supply a deterministic key derived from your business record (e.g. `enroll-{{ $json.crmId }}-{{ $json.campaignId }}`) so retries deduplicate safely. Never pass a random UUID that changes on retry.
- **At-Least-Once Event Delivery:** Anthrix delivers `session.data_ready` with bounded retries (at-least-once). Design downstream CRM/Slack updates to be idempotent using `id` (event ID) or `data.sessionId`.

---

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `401 UNAUTHENTICATED` / `KEY_REVOKED` / `KEY_EXPIRED` | Missing, invalid, revoked, or expired API key | Create a fresh key in Anthrix Integrations and update your n8n credential |
| `403 FORBIDDEN` | API key lacks the scope required for the operation | Issue a key with the scope listed in the table above |
| `409 SESSION_NOT_READY` | Session is still active or post-call capture is not finalized yet | Wait for `session.data_ready` trigger or retry later |
| `429 RATE_LIMITED` | Exceeded 120 req / 60s per key | Batch with Bulk Enroll / Bulk Generate or throttle with Wait |
| Trigger returns `401 SIGNING_SECRET_NOT_CONFIGURED` | `Webhook Signing Secret` is empty in the Anthrix API credential | Paste the `whsec_...` secret from Anthrix into the credential |
| Trigger returns `401 INVALID_SIGNATURE` | Wrong secret or proxy modified the request body | Verify the `whsec_...` secret matches the subscription and ensure reverse proxies pass raw bytes untouched |

---

## Example Workflows

See [EXAMPLE_WORKFLOWS.md](./EXAMPLE_WORKFLOWS.md) and the importable JSON files in `examples/`:
- `examples/a-participant-onboarding.json`
- `examples/b-session-result-handling.json`
- `examples/c-in-call-workflow.json`
- `examples/d-bulk-onboarding.json`

## License

[MIT](./LICENSE)
