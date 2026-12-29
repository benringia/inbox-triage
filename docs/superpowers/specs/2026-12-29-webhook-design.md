# Webhook intake: design

Milestone 2, step 1. Approved 2026-12-29 with over-cap option A.

## Intent
A contact form (through n8n or a server) can send a message to the bot: `POST /webhook/message` checks a shared
secret, validates, triages, logs and returns the run. A daily cap limits how many messages reach the model.

Not in this step: Supabase, approval endpoints, Gmail, HTTPS, CORS, direct browser calls.

## Approaches to the daily cap
- **A (chosen): hold for a person.** Over the cap, answer `202`, log as `needs_review`, no model call.
  Keeps "a message is never lost"; the log can still grow.
- B: reject with `429`. Simpler, but the message is lost unless the caller retries.

## Behaviour
- Plain `node:http`, no new packages. Listens on `127.0.0.1:8787` unless `HOST` / `PORT` say otherwise.
- `X-Webhook-Secret` header, compared in constant time, checked before the body is read. The server will not start
  unless `WEBHOOK_SECRET` has at least 16 characters.
- JSON only, at most 32 KB.
- Input: `from.email` (valid address), `from.name` (optional), `subject` (optional), `body` (required). No line
  breaks in name or subject. The server sets `id` and `receivedAt`; other fields are ignored.
- `DAILY_REQUEST_CAP` (default 50) per UTC day, kept on disk so a restart does not reset it. If the count cannot be
  read, the message is held for a person.
- Replies after triage finishes. `200` with the run, `202` when held over the cap.
- Errors: `400` bad input, `401` wrong secret, `404` other path, `405` other method, `413` too big,
  `415` not JSON, `500` the run could not be saved (caller should retry).

## Restarts
- The message is written to `pending/` before the cap and triage, and removed once the run is logged.
- At start, leftovers are logged as `needs_review` with no model call. They may duplicate a run the caller retried.

## Changes to existing code
- Each logged run stores the email. Without this a held message would be lost, since nothing else keeps it.
- `buildUserPrompt` removes `<email>` tags from message text so a message cannot close the wrapper early.
